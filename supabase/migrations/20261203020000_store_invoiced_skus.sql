-- Which SKUs each store was invoiced in the last 90 days. The stock-out picker offers only these
-- (with "Show all products" for the rest). security_invoker: the caller's RLS on shipments applies.

create or replace view public.store_invoiced_skus
with (security_invoker = true) as
select
  s.store_id,
  l.sku,
  max(s.issued_on) as last_sale,
  count(distinct s.id) as invoices
from public.shipments s
join public.shipment_lines l on l.shipment_id = s.id
where s.issued_on >= current_date - 90
  and s.issued_on <= current_date
group by s.store_id, l.sku;

grant select on public.store_invoiced_skus to authenticated;
