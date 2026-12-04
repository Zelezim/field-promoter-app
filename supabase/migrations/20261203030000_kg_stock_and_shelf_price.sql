-- Stock of by-weight products in kilograms, and the divergent shelf price.
-- The promoter counts pieces (wheels, bars); the app multiplies by the catalog net weight per piece and stores kg.
-- Without a net weight the promoter types kg directly.

alter table public.products
  add column if not exists unit text not null default 'UN',
  add column if not exists net_weight_kg numeric(8, 3) check (net_weight_kg is null or net_weight_kg > 0);

alter table public.stock_counts
  alter column on_hand type numeric(10, 2) using on_hand::numeric,
  add column if not exists shelf_price numeric(10, 2) check (shelf_price is null or shelf_price >= 0),
  add column if not exists price_tag text check (price_tag in ('too_high', 'too_low')),
  add column if not exists price_note text check (price_note is null or char_length(price_note) <= 200);

-- The tag is manual: there is no synced reference price list yet.
create or replace view public.divergent_prices
with (security_invoker = true) as
select
  v.checked_in_at::date as observed_on,
  v.store_id,
  v.promoter_id,
  c.sku,
  c.shelf_price,
  c.price_tag,
  c.price_note
from public.stock_counts c
join public.visits v on v.id = c.visit_id
where c.shelf_price is not null;

grant select on public.divergent_prices to authenticated;
