-- Re-deliveries: an order that left, was not delivered, came back and goes out again.
-- It already has an authorized invoice, so the open-orders rule (no invoice) no longer brings it.
-- A manager types the number; the nightly job fetches it from the ERP even with an invoice (never a deleted one).
-- It leaves the list after 7 days, or when it leaves on a NEW load that departed on or after the day it was
-- entered and before today. The load it came back from never ends it.

create table public.delivery_redeliveries (
  id uuid primary key default gen_random_uuid(),
  order_id text not null,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'not_found', 'closed')),
  message text,
  initial_load bigint,
  checked_at timestamptz,
  removed_at timestamptz,
  closed_at timestamptz,
  end_reason text
);

-- One live row per order number.
create unique index delivery_redeliveries_live_idx
  on public.delivery_redeliveries (order_id)
  where removed_at is null and closed_at is null;

alter table public.delivery_orders
  add column if not exists redelivery boolean not null default false,
  add column if not exists load_id bigint,
  add column if not exists load_departed_on date;

alter table public.delivery_redeliveries enable row level security;

-- Managers read and add; removing is a soft delete (removed_at). The ETL uses the service role.
create policy delivery_redeliveries_manager_read on public.delivery_redeliveries
  for select to authenticated using (public.is_manager());
create policy delivery_redeliveries_manager_insert on public.delivery_redeliveries
  for insert to authenticated with check (public.is_manager() and created_by = auth.uid());
create policy delivery_redeliveries_manager_remove on public.delivery_redeliveries
  for update to authenticated using (public.is_manager()) with check (public.is_manager());

grant select, insert, update on public.delivery_redeliveries to authenticated;
