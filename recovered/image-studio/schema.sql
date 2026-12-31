-- Drafts never replace source images. Only the authenticated Edge Function can promote them.
create table public.fashion_renders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('garment', 'miniyou')),
  status text not null default 'generating' check (status in ('generating','review','approved','rejected','failed')),
  garment_ids uuid[] not null,
  source_paths jsonb not null,
  cache_key text not null,
  image_url text,
  error text,
  model text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index fashion_renders_user_created on public.fashion_renders(user_id, created_at desc);
create index fashion_renders_cache on public.fashion_renders(user_id, cache_key);
alter table public.fashion_renders enable row level security;
create policy "Owners read their renders" on public.fashion_renders for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.fashion_renders from anon, authenticated;
grant select on public.fashion_renders to authenticated;

-- Immutable generation rows enforce limits even when users call the RPC directly.
create function public.reserve_fashion_render(p_kind text, p_garment_ids uuid[], p_source_paths jsonb, p_cache_key text, p_model text)
returns public.fashion_renders language plpgsql security definer set search_path = public, pg_temp as $$
declare owner_id uuid := auth.uid(); result public.fashion_renders;
begin
  if owner_id is null then raise exception 'Sign in required'; end if;
  if p_kind not in ('garment','miniyou') or cardinality(p_garment_ids) not between 1 and 6 then raise exception 'Invalid selection'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
  select * into result from public.fashion_renders where user_id = owner_id and cache_key = p_cache_key and status in ('review','approved') order by created_at desc limit 1;
  if found then return result; end if;
  if exists(select 1 from public.fashion_renders where user_id = owner_id and status = 'generating' and created_at > now() - interval '5 minutes') then raise exception 'A look is already rendering. Check again in a moment.'; end if;
  if (select count(*) from public.fashion_renders where user_id = owner_id and created_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') >= 10 then raise exception 'Daily studio limit reached. Come back tomorrow.'; end if;
  update public.fashion_renders set status = 'failed', error = 'The render timed out. Please try again.', updated_at = now() where user_id = owner_id and status = 'generating' and created_at <= now() - interval '5 minutes';
  insert into public.fashion_renders(user_id, kind, garment_ids, source_paths, cache_key, model) values(owner_id, p_kind, p_garment_ids, p_source_paths, p_cache_key, p_model) returning * into result;
  return result;
end $$;
revoke all on function public.reserve_fashion_render(text, uuid[], jsonb, text, text) from public, anon;
grant execute on function public.reserve_fashion_render(text, uuid[], jsonb, text, text) to authenticated;

-- Approval and garment promotion commit together, with a row lock for concurrent reviews.
create function public.review_fashion_render(p_id uuid, p_owner uuid, p_approve boolean)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare draft public.fashion_renders; piece public.clothing_items; source text; promoted jsonb := null; seen integer := 0;
begin
  select * into draft from public.fashion_renders where id = p_id and user_id = p_owner for update;
  if not found or draft.status <> 'review' or draft.image_url is null then raise exception 'Only a finished draft can be reviewed'; end if;
  if p_approve then
    for piece in select * from public.clothing_items where user_id = p_owner and id = any(draft.garment_ids) for update loop
      seen := seen + 1;
      source := case when draft.kind = 'miniyou' and piece.refinement_status = 'approved' and piece.refined_image_url is not null then piece.refined_image_url else coalesce(piece.original_image_url, piece.image_url) end;
      if source is distinct from draft.source_paths ->> piece.id::text then raise exception 'Your source photos changed. Create a fresh draft.'; end if;
    end loop;
    if seen <> cardinality(draft.garment_ids) then raise exception 'A selected piece was removed. Create a fresh draft.'; end if;
    if draft.kind = 'miniyou' then
      select image_url into source from public.mini_you_profiles where user_id = p_owner for share;
      if source is distinct from draft.source_paths ->> 'miniyou' then raise exception 'MiniYou changed. Create a fresh look.'; end if;
    else
      update public.clothing_items set refined_image_url = draft.image_url, image_url = draft.image_url, refinement_status = 'approved', image_processing_status = 'ready', image_processing_stage = 'complete', image_processed_at = now() where id = draft.garment_ids[1] and user_id = p_owner returning to_jsonb(clothing_items.*) into promoted;
    end if;
  end if;
  update public.fashion_renders set status = case when p_approve then 'approved' else 'rejected' end, updated_at = now() where id = draft.id returning * into draft;
  return jsonb_build_object('render', to_jsonb(draft), 'item', promoted);
end $$;
revoke all on function public.review_fashion_render(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.review_fashion_render(uuid, uuid, boolean) to service_role;
