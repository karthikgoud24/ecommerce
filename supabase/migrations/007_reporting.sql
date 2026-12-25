-- Keep report totals independent of the live order queue page.
set search_path=market,pg_catalog;
create function reporting() returns jsonb language sql stable set search_path=pg_catalog,market set timezone='Asia/Kolkata' as $$
with booked as (
 select id,ref,total,paid,created::date d,(snapshot->>'delivery')::int delivery,
 status not in ('cancelled','failed','rejected') valid from orders
), daily as (
 select d,sum(total) filter(where valid) revenue,sum(total-paid) filter(where valid) outstanding,
 sum(delivery) filter(where valid) shipping,count(*) filter(where not valid) cancelled from booked group by d
), by_sku as (
 select d,i.snapshot->>'sku' sku,sum(i.qty*((i.snapshot->>'price')::int+(i.snapshot->>'fee')::int)) subtotal
 from booked o join order_items i on i.sale=o.id where valid group by d,i.snapshot->>'sku'
), cashbook as (
 select created::date d,method,sum(amount) amount from payments group by 1,2
 union all select created::date,'refund',sum(amount) from refunds group by 1
), losses as (
 select created::date d,sum(case when reason='prepared loss' then qty else greatest(0,-qty) end) waste from ledger group by 1
)
select jsonb_build_object(
 'daily',coalesce((select jsonb_agg(to_jsonb(x) order by d) from daily x),'[]'),
 'sku',coalesce((select jsonb_agg(to_jsonb(x)) from by_sku x),'[]'),
 'due',coalesce((select jsonb_agg(jsonb_build_object('d',d,'ref',ref,'paid',paid,'total',total)) from booked where valid and paid<total),'[]'),
 'cashbook',coalesce((select jsonb_agg(to_jsonb(x)) from cashbook x),'[]'),
 'losses',coalesce((select jsonb_agg(to_jsonb(x)) from losses x),'[]'))
$$;
alter function public.market_api(text,jsonb,text) set schema market;
revoke all on function market.market_api(text,jsonb,text) from public;
create function public.market_api(op text,p jsonb default '{}',token text default '') returns jsonb language plpgsql security definer set search_path=pg_catalog,market as $$
declare out_data jsonb;
begin
out_data:=market.market_api(op,p,token);
if op='dashboard' and p->>'report'='true' then
 out_data:=out_data||jsonb_build_object('statistics',market.reporting());
end if;
return out_data;
end$$;
revoke all on function public.market_api(text,jsonb,text) from public;
do $$begin
if exists(select from pg_roles where rolname='service_role') then
revoke all on function public.market_api(text,jsonb,text) from anon,authenticated;
revoke all on function market.market_api(text,jsonb,text) from service_role;
grant execute on function public.market_api(text,jsonb,text) to service_role;
end if;
if to_regclass('storage.objects') is not null then
execute $p$create policy shore_private_writes on storage.objects as restrictive for all to anon,authenticated using (bucket_id <> 'catalogue') with check (bucket_id <> 'catalogue')$p$;
end if;
end$$;
reset search_path;
