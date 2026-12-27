-- Online payments use integer paise throughout. Provider data remains server-written.
set search_path=market,pg_catalog;
alter table orders add column gateway_id text unique,
 add column capture_id text unique,
 add column gateway_mode text check (gateway_mode in ('test','live')),
 add column gateway_method text,
 add column payment_state text,
 add column hold_until timestamptz,
 add column currency text not null default 'INR' check(currency='INR'),
 add column payment_error text;
alter table payments drop constraint payments_method_check;
alter table payments add check(method in ('cash','upi','razorpay'));
alter table refunds drop constraint if exists refunds_method_check;
alter table refunds drop constraint if exists payments_method_check;
alter table refunds add check(method in ('cash','upi','razorpay'));
create unique index gateway_receipt on payments(reference) where method='razorpay';
create unique index gateway_return on refunds(reference) where method='razorpay';
create index reservations_due on orders(hold_until) where paid=0 and status='placed';
create table gateway_returns(
 id uuid primary key, sale uuid not null references orders, provider_id text unique,
 amount int not null check(amount>0), reason text not null,
 state text not null check(state in ('initiated','pending','processed','failed')),
 created timestamptz not null default now(), updated timestamptz not null default now());
create unique index one_pending_return on gateway_returns(sale) where state in ('initiated','pending');
create index gateway_return_order on gateway_returns(sale);
create table gateway_log(
 id text primary key, sale uuid not null references orders, kind text not null,
 provider_id text, created timestamptz not null default now());
create index gateway_history on gateway_log(sale,created);
alter table gateway_log enable row level security;
alter table gateway_returns enable row level security;
revoke all on gateway_log,gateway_returns from public;

create function protect_online() returns trigger language plpgsql set search_path=market,pg_catalog as $$
begin
 if new.snapshot->>'payment'='razorpay' then
  if tg_op='INSERT' and new.payment_state is null then
   if new.total<100 then raise exception 'PAYMENT'; end if;
   new.hold_until:=least(now()+interval '15 minutes',new.starts);
   new.payment_state:='pending';
  elsif tg_op='UPDATE' then
   if (new.paid<>old.paid or new.refunded<>old.refunded) and current_setting('market.verified',true) is distinct from 'yes' then raise exception 'PAYMENT'; end if;
   if new.status in ('accepted','preparing','packed','ready','out','delivered','collected') and new.paid<>new.total then raise exception 'PAYMENT'; end if;
   if new.status in ('cancelled','rejected','failed') then
    if new.paid>new.refunded then new.payment_state:='refund required';
    elsif new.paid=0 then new.payment_state:=case when new.hold_until<=clock_timestamp() then 'expired' else 'cancelled' end; end if;
   end if;
  end if;
 end if;
 return new;
end$$;
create trigger protect_online before insert or update on orders for each row execute function protect_online();

-- Use the existing cancellation ledger to restore batches, slots and coupon claims once.
create function expire_reservations() returns void language plpgsql set search_path=market,pg_catalog as $$
declare v record;
begin
 for v in select ref from orders where hold_until<=now() and paid=0 and status='placed'
 order by hold_until limit 50 for update skip locked loop
 perform mutate(null,jsonb_build_object('ref',v.ref,'key',gen_random_uuid(),'status','cancelled','reason','Payment window expired'));
 end loop;
end$$;
revoke all on function expire_reservations(),protect_online() from public;
reset search_path;
