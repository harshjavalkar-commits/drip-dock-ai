-- =====================================================================
-- DripDock clothes finder: daily limits on paid AI photo reads
-- Target: Supabase project sdkkoovlyrcwtuagftnj
-- Idempotent. Adds one table and one function; changes no existing data.
-- Stores only who read a photo and when. No photo or result is kept.
-- =====================================================================
create table if not exists public.garment_scans (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists garment_scans_created_idx on public.garment_scans (created_at);
create index if not exists garment_scans_user_idx on public.garment_scans (user_id, created_at);

-- No policies: only the function below touches this table.
alter table public.garment_scans enable row level security;
revoke all on public.garment_scans from anon, authenticated;

-- Returns null when the photo may be read, or a message when a limit is reached.
-- Sign-up is open, so the limit across everyone caps what the Gemini key can spend in a day.
create or replace function public.reserve_garment_scan()
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  owner_id uuid := auth.uid();
  today timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  if owner_id is null then raise exception 'Sign in required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('garment_scans', 0));
  if (select count(*) from garment_scans where user_id = owner_id and created_at >= today) >= 80 then
    return 'You have reached today''s limit of 80 photos. Come back tomorrow.';
  end if;
  if (select count(*) from garment_scans where created_at >= today) >= 300 then
    return 'The clothes finder is resting for today. Come back tomorrow.';
  end if;
  insert into garment_scans (user_id) values (owner_id);
  return null;
end $$;
revoke all on function public.reserve_garment_scan() from public, anon;
grant execute on function public.reserve_garment_scan() to authenticated;
