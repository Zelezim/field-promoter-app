-- Delivery planner (fictional Vale Verde Dairy schema).
-- Open orders and trucks are loaded nightly by the ETL with the service role.
-- Managers read them and save plans; drivers open a shared route by token, without login.

create table public.delivery_trucks (
  id text primary key,
  label text not null,
  capacity_kg integer check (capacity_kg is null or capacity_kg > 0),
  capacity_source text not null default 'history' check (capacity_source in ('history', 'manager')),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.delivery_orders (
  order_id text primary key,
  store_id uuid not null references public.stores (id),
  ordered_on date not null,
  departure_on date,
  status text not null,
  kg numeric(10, 1) not null default 0,
  volumes integer not null default 0,
  loaded_at timestamptz not null default now()
);

create table public.delivery_order_items (
  order_id text not null references public.delivery_orders (order_id) on delete cascade,
  sku text not null references public.products (sku),
  qty integer not null check (qty > 0),
  kg numeric(10, 1) not null default 0,
  primary key (order_id, sku)
);

-- A shared route keeps only what a driver needs: no prices, no customer ids.
create table public.delivery_shared_routes (
  token text primary key default encode(gen_random_bytes(18), 'hex'),
  created_by uuid not null default auth.uid() references auth.users (id),
  route_date date not null,
  truck_label text not null,
  stops jsonb not null check (jsonb_typeof(stops) = 'array' and jsonb_array_length(stops) between 1 and 80),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

alter table public.delivery_trucks enable row level security;
alter table public.delivery_orders enable row level security;
alter table public.delivery_order_items enable row level security;
alter table public.delivery_shared_routes enable row level security;

create policy delivery_trucks_manager_read on public.delivery_trucks
  for select using (public.is_manager());
create policy delivery_trucks_manager_capacity on public.delivery_trucks
  for update using (public.is_manager()) with check (public.is_manager());
create policy delivery_orders_manager_read on public.delivery_orders
  for select using (public.is_manager());
create policy delivery_items_manager_read on public.delivery_order_items
  for select using (public.is_manager());
create policy delivery_shared_manager_insert on public.delivery_shared_routes
  for insert with check (public.is_manager() and created_by = auth.uid());
create policy delivery_shared_manager_read on public.delivery_shared_routes
  for select using (public.is_manager() and created_by = auth.uid());

-- Public read by token only: the table itself is not readable by anon.
create or replace function public.get_shared_route(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'route_date', route_date,
    'truck_label', truck_label,
    'stops', stops
  )
  from public.delivery_shared_routes
  where token = p_token and expires_at > now()
$$;

revoke all on function public.get_shared_route(text) from public;
grant execute on function public.get_shared_route(text) to anon, authenticated;
