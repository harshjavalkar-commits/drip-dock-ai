-- =====================================================================
-- DripDock clean pictures: a daily count for the clean-garment function.
-- Additive and safe to run twice. No existing table, row or policy changes.
-- =====================================================================

create table if not exists public.clean_picture_uses (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  used    integer not null default 0,
  primary key (user_id, day)
);
-- No policies on purpose: only the function's server key can read or write it.
alter table public.clean_picture_uses enable row level security;
revoke all on public.clean_picture_uses from anon, authenticated;

-- Counts one picture and says whether it is still within both limits.
create or replace function public.use_clean_picture(p_user uuid, p_person integer, p_everyone integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date; -- Cloudflare's free units return at 00:00 UTC
begin
  perform pg_advisory_xact_lock(hashtext('clean_picture_uses'));
  if coalesce((select sum(used) from public.clean_picture_uses where day = today), 0) >= p_everyone
    or coalesce((select used from public.clean_picture_uses where day = today and user_id = p_user), 0) >= p_person
  then
    return false;
  end if;
  insert into public.clean_picture_uses as u (user_id, day, used) values (p_user, today, 1)
  on conflict (user_id, day) do update set used = u.used + 1;
  return true;
end;
$$;
revoke all on function public.use_clean_picture(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.use_clean_picture(uuid, integer, integer) to service_role;
