set search_path=market,pg_catalog;
create function visible(d jsonb) returns boolean language sql stable as $$
 select d->>'state'='published' and coalesce(nullif(d->>'from','')::timestamptz,'-infinity')<=now() and coalesce(nullif(d->>'until','')::timestamptz,'infinity')>now()
$$;
create function windows(z zones) returns jsonb language sql stable set search_path=market,pg_catalog as $$
 with times as (
 select ((now() at time zone 'Asia/Kolkata')::date+i+t::time) at time zone 'Asia/Kolkata' as start,
 (now() at time zone 'Asia/Kolkata')::date+i as day
 from generate_series(0,6) i cross join jsonb_array_elements_text(z.doc->'times') t)
 select coalesce(jsonb_agg(start order by start),'[]') from times left join slots s on s.zone=z.id and starts=start
 where z.doc->>'paused'='false' and (z.doc->'days') ? extract(dow from day)::int::text
 and not ((z.doc->'closed') ? day::text)
 and start>now()+make_interval(mins=>(z.doc->>'lead')::int)
 and now() at time zone 'Asia/Kolkata'<day+(z.doc->>'cutoff')::time
 and coalesce(booked,0)<(z.doc->>'capacity')::int
$$;
create function purchase(c uuid,p jsonb,commit_order boolean) returns jsonb language plpgsql set search_path=market,pg_catalog as $$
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
 items:=items||jsonb_build_object('variant',v.id,'product',v.product,'sku',v.sku,'qty',line.qty,'cut',v.cut,'weight',v.weight,'raw',v.raw,'basis',v.basis,'price',v.price,'fee',v.fee,'name',v.doc->>'name','te',v.doc->>'te','details',v.details);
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
create function mutate(c uuid,p jsonb) returns jsonb language plpgsql set search_path=market,pg_catalog as $$
declare o orders; e events; k uuid:=(p->>'key')::uuid; s text:=p->>'status'; r text:=trim(p->>'reason'); amount_in int:=(p->>'amount')::int; l record; pickup boolean; early boolean;
begin
 select * into o from orders where ref=p->>'ref' and (c is null or customer=c) for update;
 if not found then raise exception 'DENIED';end if;
 select * into e from events where id=k;
 if found then if e.sale<>o.id or e.request is distinct from p then raise exception 'KEY';end if;return 'true';end if;
 early:=o.status in ('placed','accepted'); pickup:=(o.snapshot->>'pickup')::boolean;
 if c is not null and (s<>'cancelled' or not early) then raise exception 'DENIED';end if;
 insert into events values(k,o.id,clock_timestamp(),s,r,p);
 if s in ('payment','refund') then
 if amount_in is null or amount_in<=0 or coalesce(r,'')='' then raise exception 'PAYMENT';end if;
 if s='payment' and amount_in<=o.total-o.paid and o.status not in ('cancelled','rejected','failed') then
 insert into payments values(k,o.id,amount_in,p->>'method',r,now());
 update orders set paid=paid+amount_in where id=o.id;
 elsif s='refund' and amount_in<=o.paid-o.refunded then
 insert into refunds values(k,o.id,amount_in,p->>'method',r,now());
 update orders set refunded=refunded+amount_in where id=o.id;
 else raise exception 'PAYMENT';end if;
 return 'true';
 end if;
 if not (s=any(case o.status
 when 'placed' then array['accepted','cancelled','rejected']
 when 'accepted' then array['preparing','cancelled','rejected']
 when 'preparing' then array['packed','cancelled']
 when 'packed' then array[case when pickup then 'ready' else 'out' end,'cancelled']
 when 'ready' then array['collected','cancelled']
 when 'out' then array['delivered','failed']
 else array[]::text[] end)) then raise exception 'STAGE';end if;
 if s in ('cancelled','rejected','failed') and coalesce(r,'')='' then raise exception 'REASON';end if;
 if early and s in ('cancelled','rejected','preparing') then
 if s<>'preparing' then
 perform 1 from zones where id=o.zone for update;
 update slots set booked=booked-1 where zone=o.zone and starts=o.starts;
 delete from redemptions where sale=o.id;
 end if;
 for l in select * from allocations where sale=o.id order by batch loop
 if s='preparing' and exists(select from batches where id=l.batch and sell_by<=now()) then raise exception 'STOCK';end if;
 update batches set committed=committed-l.qty,consumed=consumed+case when s='preparing' then l.qty else 0 end where id=l.batch;
 insert into ledger(batch,sale,reason,qty) values(l.batch,o.id,case when s='preparing' then 'consume' else 'release' end,l.qty);
 end loop;
 elsif not early and s in ('cancelled','failed') then
 insert into ledger(batch,sale,reason,qty) select batch,sale,'prepared loss',qty from allocations where sale=o.id;
 end if;
 update orders set status=s where id=o.id;return 'true';
end$$;
reset search_path;
