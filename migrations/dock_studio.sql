-- =====================================================================
-- DripDock Dock Studio: editable canvases on saved outfits.
-- Run once in Supabase Dashboard -> SQL Editor, BEFORE deploying the app
-- version that contains /studio. Idempotent and additive: no existing
-- column, row or policy is changed or removed. Existing row-level
-- security on public.outfits already covers the new columns.
-- =====================================================================

alter table public.outfits
  add column if not exists canvas      jsonb,
  add column if not exists description text,
  add column if not exists tags        text[] not null default '{}'::text[],
  add column if not exists favorite    boolean not null default false,
  add column if not exists updated_at  timestamptz not null default now();

drop trigger if exists outfits_set_updated_at on public.outfits;
create trigger outfits_set_updated_at
  before update on public.outfits
  for each row execute function public.set_updated_at();

-- The live database is missing this column from mini_you.sql, so saving a
-- MiniYou style fails there. Same definition as in that file.
alter table public.mini_you_profiles
  add column if not exists style text;
alter table public.mini_you_profiles
  drop constraint if exists mini_you_profiles_style_check;
alter table public.mini_you_profiles
  add constraint mini_you_profiles_style_check
  check (style is null or style in ('minimal-3d', 'realistic-chibi'));
