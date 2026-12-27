set search_path=market,pg_catalog;
create function catalogue(priv boolean) returns jsonb language sql stable set search_path=market,pg_catalog as $$
with inv as (select product,sum(available) stock from batches where sell_by>now() and received<=now() group by 1),
packs as (select product,jsonb_agg(to_jsonb(v) order by price,fee,sku) packs from variants v where active group by product),
pics as (select product,jsonb_agg(to_jsonb(ph) order by pos) photos from photos ph group by product),
pop as (select product,sum(qty) hits from order_items join orders on sale=orders.id where status in ('delivered','collected') group by 1),
ratings as (select product,jsonb_agg(jsonb_build_object('rating',rating,'body',body)) reviews from reviews group by product)
select jsonb_build_object('shop',(select case when priv then doc else doc-'daily'-'verified'-'threshold' end from settings),
'categories',coalesce((select jsonb_agg(doc||jsonb_build_object('id',id) order by (doc->>'rank')::int) from categories),'[]'),
'products',coalesce((select jsonb_agg(f.doc||jsonb_build_object('id',f.id,'slug',slug,'photos',coalesce(photos,'[]'),'packs',packs,'stock',coalesce(stock,0),'hits',coalesce(hits,0),'reviews',coalesce(reviews,'[]')) order by (f.doc->>'featured')::boolean desc,(f.doc->>'rank')::int,slug)
from products f join packs v on v.product=f.id left join inv i on i.product=f.id left join pics h on h.product=f.id left join pop o on o.product=f.id left join ratings r on r.product=f.id where priv or visible(f.doc)),'[]'),
'zones',coalesce((select jsonb_agg(z.doc||jsonb_build_object('id',z.id,'slots',windows(z)) order by (z.doc->>'priority')::int) from zones z),'[]'),
'coupons',coalesce((select jsonb_agg(doc||jsonb_build_object('code',code)) from coupons where priv or visible(doc)),'[]'),
'redirects',coalesce((select jsonb_object_agg(r.slug,f.slug) from redirects r join products f on f.id=r.product where visible(f.doc)),'{}'))
$$;
create function sales(c uuid,p jsonb) returns jsonb language sql stable set search_path=market,pg_catalog as $$
 select coalesce(jsonb_agg((case when c is null then to_jsonb(o)-'fingerprint'-'ikey' else to_jsonb(o)-'internal'-'driver'-'fingerprint'-'ikey'-'customer' end)||
 jsonb_build_object('events',(select jsonb_agg(to_jsonb(e)-'request' order by created) from events e where e.sale=o.id),
 'payments',coalesce((select jsonb_agg(to_jsonb(t)) from payments t where t.sale=o.id),'[]'),
 'refunds',coalesce((select jsonb_agg(to_jsonb(t)) from refunds t where t.sale=o.id),'[]')) order by created desc),'[]')
 from (select * from orders where (c is null or customer=c) and (p->>'ref' is null or ref=p->>'ref') and (p->>'start' is null or created>=(p->>'start')::timestamptz) and (p->>'end' is null or created<(p->>'end')::timestamptz) order by created desc limit 200 offset coalesce((p->>'offset')::int,0)) o
$$;
create function edit(op text,p jsonb) returns jsonb language plpgsql set search_path=market,pg_catalog as $$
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
 delete from translations where product=uid;
 insert into translations values(uid,'en',p->>'name',p->>'description'),(uid,'te',p->>'te',p->>'descriptionTe');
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
create function hit(k text,maximum int,period_s int) returns boolean language plpgsql set search_path=market,pg_catalog as $$
declare n int;begin
 insert into limits values(k,1,now()+make_interval(secs=>period_s)) on conflict(bucket) do update set hits=case when limits.until_at<=now() then 1 else limits.hits+1 end,until_at=case when limits.until_at<=now() then excluded.until_at else limits.until_at end returning hits into n;
 return n<=maximum;end$$;
create function account(c uuid) returns jsonb language sql stable set search_path=market,pg_catalog as $$
 select jsonb_build_object('name',name,'phone',phone,'addresses',coalesce((select jsonb_agg(doc||jsonb_build_object('id',id) order by (doc->>'primary')::boolean desc) from addresses where customer=c),'[]'),
 'cart',coalesce((select items from carts where customer=c),'{}'),'saved',coalesce((select saved from carts where customer=c),'{}'),
 'favourites',coalesce((select jsonb_agg(product) from favourites where customer=c),'[]'),
 'tickets',coalesce((select jsonb_agg(to_jsonb(t)-'customer') from tickets t where customer=c),'[]')) from customers where id=c
$$;
reset search_path;
