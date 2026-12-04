-- Voice notes on stock-outs. The audio lives in a private bucket; the transcript is filled by the
-- ai-transcribe function when a provider is configured (otherwise it stays null and the audio is still playable).

create table public.stockout_notes (
  id uuid primary key default gen_random_uuid(),
  stockout_id bigint references public.stockouts (id) on delete cascade,
  visit_id uuid references public.visits (id) on delete cascade,
  store_id uuid not null references public.stores (id),
  promoter_id uuid not null references public.promoters (id),
  sku text not null references public.products (sku),
  observed_on date not null,
  audio_path text not null,
  seconds integer not null check (seconds between 1 and 600),
  transcript text,
  created_at timestamptz not null default now()
);

alter table public.stockout_notes enable row level security;

create policy stockout_notes_read on public.stockout_notes
  for select to authenticated
  using (public.is_manager() or promoter_id = public.my_promoter_id());
create policy stockout_notes_insert on public.stockout_notes
  for insert to authenticated
  with check (promoter_id = public.my_promoter_id());

grant select, insert on public.stockout_notes to authenticated;

insert into storage.buckets (id, name, public)
values ('stockout-audio', 'stockout-audio', false)
on conflict (id) do nothing;

-- Files are stored as <promoter id>/<note id>.<ext>.
create policy stockout_audio_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'stockout-audio' and (storage.foldername(name))[1] = public.my_promoter_id()::text);
create policy stockout_audio_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'stockout-audio'
    and (public.is_manager() or (storage.foldername(name))[1] = public.my_promoter_id()::text)
  );
