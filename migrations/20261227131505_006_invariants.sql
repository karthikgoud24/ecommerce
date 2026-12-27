set search_path=market,pg_catalog;
create index if not exists payment_order on payments(sale);
create index if not exists refund_order on refunds(sale);
create index if not exists ticket_customer on tickets(customer);
create index if not exists payment_date on payments(created);
create index if not exists refund_date on refunds(created);
create index if not exists ledger_batch on ledger(batch,created);
create index if not exists order_day on orders(created desc);
create index if not exists order_state on orders(status,starts);
create index if not exists limit_cleanup on limits(until_at);
create index if not exists challenge_cleanup on challenges(expires);
alter table orders add constraint stage check(status in ('placed','accepted','preparing','packed','ready','out','delivered','collected','cancelled','rejected','failed'));
alter table settings add constraint open_verified check(doc->>'enabled' is distinct from 'true' or doc->>'verified' is not distinct from 'true');
alter table variants add constraint pack_consumption check((basis<>'net' or raw>=weight) and (basis<>'gross' or raw=weight) and (yield_g is null or yield_g between 1 and raw));
alter table variants add constraint sku_cut check(cut in ('whole','curry','fry','cleaned','boneless'));
create function validate_zone() returns trigger language plpgsql set search_path=pg_catalog,market as $$
begin
if (new.doc->>'radius')::int>0 and exists(select from settings where doc->>'lat' is null or doc->>'lng' is null) then raise exception 'PIN';end if;
return new;
end$$;
create trigger check_radius before insert or update on zones for each row execute function validate_zone();
create function validate_settings() returns trigger language plpgsql set search_path=pg_catalog,market as $$
begin
if (new.doc->>'lat' is null or new.doc->>'lng' is null) and exists(select from zones where (doc->>'radius')::int>0) then raise exception 'PIN';end if;
return new;
end$$;
create trigger check_centre before update on settings for each row execute function validate_settings();
do $$declare role_name text;begin
foreach role_name in array array['anon','authenticated'] loop
if exists(select from pg_roles where rolname=role_name) then
execute format('revoke all on schema market from %I',role_name);
execute format('revoke all on all tables in schema market from %I',role_name);
execute format('revoke all on all functions in schema market from %I',role_name);
end if;end loop;
if to_regclass('public.shore_versions') is not null then alter table public.shore_versions enable row level security;end if;
end$$;
reset search_path;
