create function public.market_api(op text,p jsonb default '{}',token text default '') returns jsonb language plpgsql security definer set search_path=pg_catalog,market set timezone='UTC' as $$
declare c uuid; own uuid; h text:=p->>'hash'; ph text:=p->>'phone'; ch challenges; a uuid; pair record; value_in int; d jsonb; sid uuid;
begin
case op
when 'catalogue' then return catalogue(false);
when 'rate' then return to_jsonb(hit(p->>'bucket',(p->>'max')::int,(p->>'seconds')::int));
when 'begin' then
delete from challenges where expires<=now();delete from sessions where expires<=now();delete from limits where until_at<=now();
if not hit('delay'||ph,1,30) or not hit('phone'||ph,4,3600) or not hit('ip'||(p->>'ip'),10,3600) or not hit('day'||(now() at time zone 'Asia/Kolkata')::date,(select (doc->>'daily')::int from settings),86400) then raise exception 'RATE';end if;
select * into ch from challenges where hash=token and phone=ph and req is not null and attempts<5 for update;
delete from challenges where hash=token;
insert into challenges(hash,phone,channel,expires) values(h,ph,p->>'channel',now()+interval '5 minutes');
return to_jsonb(ch.req);
when 'sent' then update challenges set req=p->>'req' where hash=h;return 'true';
when 'attempt' then
update challenges set attempts=attempts+1 where hash=token and req is not null and expires>now() and attempts<5 and purpose='login' returning * into ch;
if not found then raise exception 'EXPIRED';end if;
return to_jsonb(ch);
when 'consume' then
delete from challenges where hash=token and req=p->>'req' and phone=ph and attempts between 1 and 5 and expires>now() returning * into ch;
if not found then raise exception 'EXPIRED';end if;
insert into customers(phone) values(ph) on conflict(phone) do update set phone=excluded.phone returning id into c;
delete from sessions where hash=p->>'old';
insert into sessions(hash,customer,expires) values(h,c,now()+interval '30 days');
return 'true';
when 'owner' then return (select jsonb_build_object('enroll',enroll_until>now(),'epoch',epoch) from owners where active and id=(p->>'id')::uuid);
when 'issue' then
update owners set enroll_until=null where active and id=(p->>'id')::uuid returning id into own;
if not found then raise exception 'DENIED';end if;
insert into sessions(hash,owner_id,epoch,expires) select h,id,epoch,now()+interval '15 minutes' from owners where id=own;
return 'true';
when 'logout' then delete from sessions where hash=token;return 'true';
else null;end case;
select customer,owner_id into c,own from sessions where hash=token and expires>now();
if own is not null and exists(select from owners o join sessions s on s.owner_id=o.id and s.epoch=o.epoch where s.hash=token and o.active) then
update sessions set expires=now()+interval '15 minutes' where hash=token;
if op='check' then return (select jsonb_build_object('id',own,'fresh',issued>now()-interval '5 minutes') from sessions where hash=token);end if;
if op='dashboard' then
return catalogue(true)||jsonb_build_object('orders',sales(null,p),
'batches',coalesce((select jsonb_agg(to_jsonb(t) order by received desc) from batches t),'[]'),
'ledger',coalesce((select jsonb_agg(to_jsonb(t)) from (select * from ledger order by id desc limit 500) t),'[]'),
'customers',coalesce((select jsonb_agg(to_jsonb(t)) from (select id,name,right(phone,4) phone,created from customers order by created desc limit 500) t),'[]'),
'tickets',coalesce((select jsonb_agg(to_jsonb(t) order by created desc) from tickets t),'[]'),
'audit',coalesce((select jsonb_agg(to_jsonb(t)) from (select * from audit order by id desc limit 100) t),'[]'));
end if;
if op='import' then for d in select value from jsonb_array_elements(p->'products') loop perform edit('product',d);end loop;return 'true';end if;
return edit(op,p);
end if;
if op='me' and c is null then return null;end if;
if c is null then raise exception 'AUTH';end if;
case op
when 'me' then return account(c);
when 'everywhere' then delete from sessions where customer=c;return 'true';
when 'profile' then update customers set name=p->>'name' where id=c;
when 'address' then
perform 1 from customers where id=c for update;
if p->>'primary'='true' then update addresses set doc=doc||'{"primary":false}' where customer=c;end if;
insert into addresses values(coalesce((p->>'id')::uuid,gen_random_uuid()),c,p-'id') on conflict(id) do update set doc=excluded.doc where addresses.customer=c;
if not found then raise exception 'DENIED';end if;
when 'delete' then delete from addresses where id=(p->>'id')::uuid and customer=c;if not found then raise exception 'DENIED';end if;
when 'favourite' then
if (p->>'on')::boolean then insert into favourites values(c,(p->>'id')::uuid) on conflict do nothing;else delete from favourites where customer=c and product=(p->>'id')::uuid;end if;
when 'merge','cart' then
insert into carts(customer) values(c) on conflict do nothing;
select items into d from carts where customer=c for update;
if op='merge' then
insert into merges values(c,(p->>'id')::uuid) on conflict do nothing;
if not found then return account(c);end if;
for pair in select * from jsonb_each_text(p->'items') loop
value_in:=coalesce((d->>pair.key)::int,0)+pair.value::int;
d:=d||jsonb_build_object(pair.key,least(value_in,20));
end loop;
update carts set items=d,saved=saved||(p->'saved') where customer=c;
else update carts set items=p->'items',saved=p->'saved' where customer=c;end if;
when 'quote','place' then return purchase(c,p,op='place');
when 'result' then return (select to_jsonb(ref) from orders where customer=c and ikey=(p->>'key')::uuid);
when 'orders' then return sales(c,p);
when 'cancel' then return mutate(c,p);
when 'ticket','review' then
if p->>'ref' is not null then select id into sid from orders where ref=p->>'ref' and customer=c;if not found then raise exception 'DENIED';end if;end if;
if op='ticket' then insert into tickets(customer,sale,kind,body) values(c,sid,p->>'kind',p->>'body');
else
a:=(p->>'product')::uuid;
if not exists(select from order_items i join orders o on i.sale=o.id where sale=sid and product=a and status in ('collected','delivered')) then raise exception 'DENIED';end if;
insert into reviews(customer,product,sale,rating,body) values(c,a,sid,(p->>'rating')::int,p->>'body') on conflict(customer,product) do update set body=excluded.body,rating=excluded.rating;
end if;
else raise exception 'DENIED';end case;
return account(c);
end$$;
revoke all on function public.market_api(text,jsonb,text) from public;
revoke all on all functions in schema market from public;
do $$declare role_name text;begin
foreach role_name in array array['anon','authenticated'] loop
if exists(select from pg_roles where rolname=role_name) then
execute format('revoke all on function public.market_api(text,jsonb,text) from %I',role_name);
if to_regclass('public.shore_versions') is not null then execute format('revoke all on public.shore_versions from %I',role_name);end if;
end if;end loop;
if exists(select from pg_roles where rolname='service_role') then grant execute on function public.market_api(text,jsonb,text) to service_role;end if;
end$$;
