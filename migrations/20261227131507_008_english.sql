-- Keep fulfilled orders and their immutable snapshots intact.
-- Product names and descriptions are already stored on the catalogue documents.
set search_path = market, pg_catalog;

update settings set doc = doc - array['languages','te','hoursTe','announcementTe','aboutTe','faqTe','policyTe'];
update categories set doc = doc - array['te','descriptionTe'];
update products set doc = doc - array['te','descriptionTe'];

-- Remove retired search terms without losing other owner-supplied aliases.
update products set doc = jsonb_set(doc, '{aliases}', to_jsonb(coalesce((
  select string_agg(term, ',' order by pos)
  from unnest(string_to_array(doc->>'aliases', ',')) with ordinality as terms(term,pos)
  where term !~ U&'[\0C00-\0C7F]'
), ''))) where doc->>'aliases' ~ U&'[\0C00-\0C7F]';

create or replace function edit(op text,p jsonb) returns jsonb language plpgsql set search_path=market,pg_catalog as $$
declare d jsonb:=p-'id'; uid uuid; x jsonb; ix int:=0; prev text; b batches; delta int;
begin
 insert into audit(action,object) values(op,coalesce(p->>'id',p->>'ref',p->>'code'));
 case op
 when 'settings' then update settings set doc=p;
 when 'category' then insert into categories values(p->>'id',d) on conflict(id) do update set doc=excluded.doc;
 when 'coupon' then insert into coupons values(p->>'code',p-'code') on conflict(code) do update set doc=excluded.doc;
 when 'zone' then insert into zones values(coalesce((p->>'id')::uuid,gen_random_uuid()),d-'slots') on conflict(id) do update set doc=excluded.doc;
 when 'product' then
 uid:=coalesce((p->>'id')::uuid,gen_random_uuid());
 select slug into prev from products where id=uid for update;
 if exists(select 1 from redirects where slug=p->>'slug' and product<>uid) then raise exception 'SLUG';end if;
 delete from redirects where slug=p->>'slug' and product=uid;
 if prev<>p->>'slug' then insert into redirects values(prev,uid);end if;
 insert into products values(uid,p->>'slug',d-'packs'-'photos'-'slug'-'stock'-'reviews'-'hits') on conflict(id) do update set doc=excluded.doc,slug=excluded.slug;
 delete from photos where product=uid;
 for x in select value from jsonb_array_elements(p->'photos') loop
 insert into photos values(uid,ix,x->>'src',x->>'alt');ix:=ix+1;end loop;
 update variants set active=false where product=uid;
 for x in select value from jsonb_array_elements(p->'packs') loop
 insert into variants values(coalesce((x->>'id')::uuid,gen_random_uuid()),uid,x->>'sku',x->>'cut',x->>'basis',(x->>'weight')::int,(x->>'raw')::int,(x->>'price')::int,(x->>'fee')::int,coalesce(x->>'details',''),(x->>'yield_g')::int,true)
 on conflict(id) do update set sku=excluded.sku,cut=excluded.cut,basis=excluded.basis,weight=excluded.weight,raw=excluded.raw,price=excluded.price,fee=excluded.fee,details=excluded.details,yield_g=excluded.yield_g,active=true where variants.product=uid;
 if not found then raise exception 'DENIED';end if;
 end loop;
 return to_jsonb(uid);
 when 'batch' then
 insert into batches(product,qty,received,sell_by,cost,supplier,notes) values((p->>'product')::uuid,(p->>'qty')::int,coalesce((p->>'received')::timestamptz,now()),(p->>'sell_by')::timestamptz,(p->>'cost')::int,p->>'supplier',p->>'notes') returning * into b;
 insert into ledger(batch,reason,qty) values(b.id,'received',b.qty);
 when 'adjust' then
 select * into strict b from batches where id=(p->>'id')::uuid for update;
 delta:=(p->>'qty')::int-b.available;
 update batches set wasted=wasted+greatest(-delta,0),qty=qty+greatest(delta,0) where id=b.id;
 insert into ledger(batch,reason,qty) values(b.id,p->>'reason',delta);
 when 'assign' then update orders set driver=p->>'driver',internal=p->>'internal' where ref=p->>'ref';
 when 'resolve' then update tickets set resolution=p->>'resolution' where id=(p->>'id')::uuid;
 when 'transition' then return mutate(null,p);
 when 'revoke' then update owners set epoch=epoch+1;delete from sessions where owner_id is not null;
 else raise exception 'DENIED';end case;
 return 'true';
end$$;

create or replace function purchase(c uuid,p jsonb,commit_order boolean) returns jsonb language plpgsql set search_path=market,pg_catalog as $$
declare
 cfg jsonb; z zones; a jsonb; v record; line record; b batches; x jsonb; bill jsonb; items jsonb:='[]'; counts jsonb:='{}';
 oid uuid; old orders; key_id uuid:=(p->>'key')::uuid; fp text:=md5(p::text); slot_time timestamptz:=(p->>'slot')::timestamptz;
 deal jsonb; code_in text:=upper(trim(p->>'coupon')); sub int:=0; prep int:=0; eligible int:=0; shipping int; discount int:=0; tax int; payable int;
 remaining int; n int; k int; distance double precision; pickup boolean;
begin
 if c is null then raise exception 'AUTH';end if;
 perform 1 from customers where id=c for update;
 if commit_order then
 select * into old from orders where customer=c and ikey=key_id;
 if found then if old.fingerprint<>fp then raise exception 'KEY';end if;return to_jsonb(old.ref);end if;
 end if;
 select doc into cfg from settings for share;
 if cfg->>'enabled' is distinct from 'true' then raise exception 'CLOSED';end if;
 if not (cfg->'payments' ? (p->>'payment')) then raise exception 'PAYMENT';end if;
 select * into z from zones where id=(p->>'zone')::uuid for update;
 if not found then raise exception 'ZONE';end if;
 pickup:=(z.doc->>'pickup')::boolean;
 if not pickup then
 select doc into a from addresses where customer=c and id=(p->>'address')::uuid for share;
 if a is null or lower(trim(a->>'locality'))<>lower(trim(z.doc->>'name')) or a->>'pin'<>z.doc->>'pin' or lower(trim(a->>'city'))<>'karimnagar' or lower(trim(a->>'state'))<>'telangana' then raise exception 'ZONE';end if;
 if (z.doc->>'radius')::int>0 and a->>'lat' is not null then
 distance:=6371000*acos(least(1,cos(radians((cfg->>'lat')::float))*cos(radians((a->>'lat')::float))*cos(radians((cfg->>'lng')::float-(a->>'lng')::float))+sin(radians((cfg->>'lat')::float))*sin(radians((a->>'lat')::float))));
 if distance+(a->>'accuracy')::float>=(z.doc->>'radius')::int or (a->>'accuracy')::float>100 then raise exception 'PIN';end if;
 end if;
 end if;
 if slot_time is null or not exists(select from jsonb_array_elements_text(windows(z)) t where t::timestamptz=slot_time) then raise exception 'SLOT';end if;
 if commit_order then
 insert into slots values(z.id,slot_time,1) on conflict(zone,starts) do update set booked=slots.booked+1;
 end if;
 if coalesce(code_in,'')<>'' then
 select doc into deal from coupons where code=code_in for update;
 if deal is null or not visible(deal) or (select count(*) from redemptions where code=code_in)>=(deal->>'limit')::int or (select count(*) from redemptions where code=code_in and customer=c)>=(deal->>'per')::int then raise exception 'COUPON';end if;
 end if;
 if p->'items'='{}' or p->'items' is null then raise exception 'EMPTY';end if;
 for line in select key,value::int qty from jsonb_each_text(p->'items') order by key loop
 if line.qty not between 1 and 20 then raise exception 'LIMIT';end if;
 select s.*,f.doc into v from variants s join products f on f.id=s.product where s.id=line.key::uuid and s.active and visible(f.doc) and f.doc->>'sold'='false' for share;
 if not found then raise exception 'STOCK';end if;
 sub:=sub+v.price*line.qty;prep:=prep+v.fee*line.qty;
 if deal is not null and (deal->'products'='[]' or deal->'products' ? v.product::text) then eligible:=eligible+v.price*line.qty;end if;
 items:=items||jsonb_build_object('variant',v.id,'product',v.product,'sku',v.sku,'qty',line.qty,'cut',v.cut,'weight',v.weight,'raw',v.raw,'basis',v.basis,'price',v.price,'fee',v.fee,'name',v.doc->>'name','details',v.details);
 counts:=counts||jsonb_build_object(v.product::text,coalesce((counts->>v.product::text)::int,0)+v.raw*line.qty);
 end loop;
 if sub<(z.doc->>'minimum')::int then raise exception 'MINIMUM';end if;
 shipping:=case when pickup or sub>=(z.doc->>'free')::int then 0 else (z.doc->>'fee')::int end;
 if deal is not null then
 if eligible=0 or sub<(deal->>'minimum')::int then raise exception 'COUPON';end if;
 if deal->>'type'='delivery' then shipping:=0;
 else discount:=least(eligible,(deal->>'cap')::int,case when deal->>'type'='flat' then (deal->>'amount')::int else (eligible::bigint*(deal->>'amount')::int+5000)/10000 end);end if;
 end if;
 tax:=((sub+prep-discount)::bigint*(cfg->>'tax')::int+5000)/10000;
 payable:=sub+prep-discount+tax+shipping;
 bill:=jsonb_build_object('shop',cfg->>'name','contact',cfg->>'phone','gst',cfg->>'gst','location',cfg->>'location','items',items,'pickup',pickup,'zone',z.doc->>'name','address',a,'slot',slot_time,'phone',p->>'phone','name',p->>'name','notes',p->>'notes','payment',p->>'payment','coupon',code_in,'subtotal',sub,'prep',prep,'discount',discount,'delivery',shipping,'tax',tax,'total',payable);
 if commit_order then
 if p->>'quote' is distinct from md5(bill::text) then raise exception 'STALE';end if;
 insert into orders(customer,zone,starts,snapshot,total,ikey,fingerprint) values(c,z.id,slot_time,bill,payable,key_id,fp) returning id into oid;
 insert into events(id,sale,status) values(gen_random_uuid(),oid,'placed');
 if deal is not null then insert into redemptions values(code_in,c,oid);end if;
 for x in select value from jsonb_array_elements(items) loop
 insert into order_items values(oid,(x->>'variant')::uuid,(x->>'product')::uuid,(x->>'qty')::int,x);
 end loop;
 end if;
 for line in select * from jsonb_each_text(counts) order by key loop
 remaining:=line.value::int;
 for b in select * from batches where product=line.key::uuid and available>0 and received<=now() and sell_by>greatest(slot_time,clock_timestamp()) order by sell_by,id for update loop
 n:=least(remaining,b.available);
 if commit_order then
 update batches set committed=committed+n where id=b.id;
 insert into allocations values(oid,b.id,n);
 insert into ledger(batch,sale,reason,qty) values(b.id,oid,'reserve',n);
 end if;
 remaining:=remaining-n;exit when remaining=0;
 end loop;
 if remaining>0 then raise exception 'STOCK';end if;
 end loop;
 if not commit_order then return bill||jsonb_build_object('quote',md5(bill::text));end if;
 update carts set items='{}' where customer=c;
 return (select to_jsonb(ref) from orders where id=oid);
end$$;

drop table translations;
reset search_path;
