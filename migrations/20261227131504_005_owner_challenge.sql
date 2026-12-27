create function public.take_login(bucket_name text) returns boolean language plpgsql security invoker set search_path=pg_catalog,market as $$
begin delete from limits where bucket=bucket_name and bucket like 'login%' and until_at>now();return found;end$$;
revoke all on function public.take_login(text) from public;

