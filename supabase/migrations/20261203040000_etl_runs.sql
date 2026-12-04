-- One row per nightly run, so the manager desk can say how fresh the ERP data is
-- (ok, stale after 26 h, failed, never). Written with the service role.

create table public.etl_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'ok', 'failed')),
  shipment_lines integer,
  message text check (message is null or char_length(message) <= 300)
);

alter table public.etl_runs enable row level security;

create policy etl_runs_manager_read on public.etl_runs
  for select to authenticated using (public.is_manager());

grant select on public.etl_runs to authenticated;
