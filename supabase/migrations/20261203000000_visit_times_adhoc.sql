-- Check-in and check-out with time and GPS, one open visit per promoter, and ad-hoc visits.
-- Times and averages are management data: the app shows them to managers only.

alter table public.visits
  add column if not exists checked_out_at timestamptz,
  add column if not exists checkout_latitude double precision,
  add column if not exists checkout_longitude double precision,
  add column if not exists checkin_accuracy_m numeric(8, 1),
  add column if not exists checkout_accuracy_m numeric(8, 1),
  add column if not exists checkin_auto boolean not null default false,
  add column if not exists no_gps boolean not null default false;

-- "Completed" now means a check-out happened. Visits closed before this migration keep their time.
update public.visits
  set checked_out_at = coalesce(checked_out_at, completed_at)
  where status = 'completed' and checked_out_at is null;

-- A promoter has one open visit at a time; the app also blocks a second check-in with a clear message.
create unique index if not exists visits_one_open_per_promoter_idx
  on public.visits (promoter_id)
  where status = 'checked_in';

-- Ad-hoc visits: a promoter adds a store from their own portfolio to today's agenda.
-- The nightly job rebuilds planned stops but never cancels adhoc = true rows.
alter table public.agenda_stops
  add column if not exists adhoc boolean not null default false,
  add column if not exists position text check (position in ('first', 'after', 'last')),
  add column if not exists after_stop_id text references public.agenda_stops (id) on delete set null,
  add column if not exists added_by uuid references auth.users (id);

create policy agenda_adhoc_insert on public.agenda_stops
  for insert to authenticated
  with check (
    adhoc
    and promoter_id = public.my_promoter_id()
    and added_by = auth.uid()
    and visit_date = current_date
    and exists (
      select 1 from public.routes r
      where r.promoter_id = public.my_promoter_id() and r.store_id = agenda_stops.store_id
    )
  );

grant insert on public.agenda_stops to authenticated;
