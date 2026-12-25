create function public.take_login(bucket_name text) returns boolean language plpgsql security definer set search_path=pg_catalog,market as $$
begin delete from limits where bucket=bucket_name and bucket like 'login%' and until_at>now();return found;end$$;
revoke all on function public.take_login(text) from public;
do $$begin if exists(select from pg_roles where rolname='service_role') then
revoke all on function public.take_login(text) from anon,authenticated;
grant execute on function public.take_login(text) to service_role;end if;end$$;
