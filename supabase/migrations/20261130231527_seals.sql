-- ============================================================
-- Slice 05 (migration 1): sealable locations, container moves
-- and seals.
--
--   locations.sealable: the location can be sealed (spec: Internal
--   cabinet 2, the response bag, the medication insert). Defaults
--   to false; an admin toggles it.
--
--   locations.needs_restock: set true by break_seal, cleared by
--   seal_location. Displayed as "Opened, needs restock". Not
--   copied by clone_location (a copy starts fresh).
--
--   location_moves: the append-only container-move log. One row
--   per re-parent of a sealable container: which location moved,
--   from which parent to which, who, when and why. Never updated
--   or deleted; corrections are new rows.
--
--   location_seals: the append-only seal event log. One row per
--   'seal' (new seal number recorded) or 'break' (who, when,
--   reason). Current status is derived from the latest event in
--   the seal_status_view below, never stored on the location.
--
-- Reads: RLS — every member of the org reads both event tables
-- (is_org_member, same pattern as stock). Writes: DML revoked
-- from anon, authenticated AND service_role; all writes flow
-- through the admin-gated RPCs below.
--
--   seal_location(org, location_id, seal_number, p_caller)
--     Refused unless the location is sealable. Records a 'seal'
--     event and clears needs_restock.
--   break_seal(org, location_id, reason, p_caller)
--     Refused when the location has no current seal, or the
--     reason is empty. Records a 'break' event and sets
--     needs_restock = true.
--   set_sealable(org, location_id, sealable, p_caller)
--     Toggles the flag.
-- ============================================================

alter table public.locations
  add column if not exists sealable boolean not null default false,
  add column if not exists needs_restock boolean not null default false;

-- ============================================================
-- location_moves: append-only container-move log.
-- ============================================================
create table if not exists public.location_moves (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  location_id uuid not null,
  from_parent_id uuid,
  to_parent_id uuid,
  moved_by uuid not null,
  reason text not null,
  created_at timestamptz not null default now(),
  constraint location_moves_reason_not_empty check (char_length(trim(reason)) >= 1)
);

create index if not exists location_moves_org_idx on public.location_moves (org_id);
create index if not exists location_moves_location_idx on public.location_moves (location_id, created_at);

grant select on public.location_moves to authenticated;
revoke insert, update, delete on public.location_moves from anon, authenticated;
revoke insert, update, delete on public.location_moves from service_role;

alter table public.location_moves enable row level security;
alter table public.location_moves force row level security;
drop policy if exists location_moves_member_read on public.location_moves;
create policy location_moves_member_read on public.location_moves
  for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists location_moves_admin_write on public.location_moves;
create policy location_moves_admin_write on public.location_moves
  for all to authenticated
  using (public.is_active_admin(org_id, auth.uid()))
  with check (public.is_active_admin(org_id, auth.uid()));
-- ============================================================
-- location_seals: append-only seal event log.
-- ============================================================
create table if not exists public.location_seals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  location_id uuid not null,
  event_type text not null check (event_type in ('seal', 'break')),
  seal_number text,
  reason text,
  actor_id uuid not null,
  created_at timestamptz not null default now(),
  constraint location_seals_seal_needs_number check (
    event_type <> 'seal' or (seal_number is not null and char_length(trim(seal_number)) >= 1)
  ),
  constraint location_seals_break_needs_reason check (
    event_type <> 'break' or (reason is not null and char_length(trim(reason)) >= 1)
  )
);

create index if not exists location_seals_org_idx on public.location_seals (org_id);
create index if not exists location_seals_location_idx on public.location_seals (location_id, created_at);

grant select on public.location_seals to authenticated;
revoke insert, update, delete on public.location_seals from anon, authenticated;
revoke insert, update, delete on public.location_seals from service_role;

alter table public.location_seals enable row level security;
alter table public.location_seals force row level security;
drop policy if exists location_seals_member_read on public.location_seals;
create policy location_seals_member_read on public.location_seals
  for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists location_seals_admin_write on public.location_seals;
create policy location_seals_admin_write on public.location_seals
  for all to authenticated
  using (public.is_active_admin(org_id, auth.uid()))
  with check (public.is_active_admin(org_id, auth.uid()));
revoke select on public.location_seals from anon;

-- ============================================================
-- seal_status_view: the current seal status of a location,
-- derived from the latest event at read time (never stored).
-- security_invoker so the underlying table RLS (member read)
-- still applies.
--
--   status: 'sealed' | 'broken' | 'never_sealed'
--   seal_number / sealed_by / sealed_at: the current seal when
--     status = 'sealed'.
--   broken_at / break_reason: the latest break when status =
--     'broken'.
-- ============================================================
create or replace view public.seal_status_view
with (security_invoker = true) as
with latest as (
  select
    s.id as event_id,
    s.org_id,
    s.location_id,
    s.event_type,
    s.seal_number,
    s.reason,
    s.actor_id,
    s.created_at,
    row_number() over (
      partition by s.location_id
      order by s.created_at desc, s.id desc
    ) as rn
  from public.location_seals s
)
select
  l.id as location_id,
  l.org_id,
  l.sealable,
  l.needs_restock,
  case
    when le.event_id is not null then
      case le.event_type
        when 'seal' then 'sealed'
        else 'broken'
      end
    else 'never_sealed'
  end as status,
  case when le.event_id is not null and le.event_type = 'seal' then le.seal_number end as seal_number,
  case when le.event_id is not null and le.event_type = 'seal' then le.actor_id end as sealed_by,
  case when le.event_id is not null and le.event_type = 'seal' then le.created_at end as sealed_at,
  case when le.event_id is not null and le.event_type = 'break' then le.created_at end as broken_at,
  case when le.event_id is not null and le.event_type = 'break' then le.reason end as break_reason
from public.locations l
left join latest le on le.location_id = l.id and le.rn = 1
order by l.id;

grant select on public.seal_status_view to authenticated;
revoke select on public.seal_status_view from anon;

-- ============================================================
-- Seal write RPCs. The app calls them with the service-role
-- client and passes p_caller = the acting admin's user id. The
-- admin gate still enforces admin-only; each returns a status
-- object instead of raising.
-- ============================================================

-- seal_location: admin of the org. The location must exist in
-- the org and be sealable. Records a 'seal' event and clears
-- needs_restock (a fresh seal = contents trusted again).
create or replace function public.seal_location(
  p_org uuid, p_location uuid, p_seal_number text, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.locations%rowtype;
  v_id uuid;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if char_length(trim(coalesce(p_seal_number, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_seal_number');
  end if;

  select * into v_row from public.locations
  where id = p_location and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;
  if not v_row.sealable then
    return jsonb_build_object('ok', false, 'error', 'not_sealable');
  end if;

  insert into public.location_seals (org_id, location_id, event_type, seal_number, actor_id)
  values (p_org, p_location, 'seal', trim(p_seal_number), p_caller)
  returning id into v_id;

  update public.locations set needs_restock = false
  where id = p_location and org_id = p_org;

  return jsonb_build_object('ok', true, 'seal_event_id', v_id);
end;
$$;

grant execute on function public.seal_location(uuid, uuid, text, uuid) to authenticated, service_role;
revoke execute on function public.seal_location(uuid, uuid, text, uuid) from anon;

-- break_seal: admin of the org. Refused when the location has
-- no current seal (nothing to break), or the reason is empty.
-- Records a 'break' event and sets needs_restock = true.
create or replace function public.break_seal(
  p_org uuid, p_location uuid, p_reason text, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.locations%rowtype;
  v_last public.location_seals%rowtype;
  v_id uuid;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'missing_reason');
  end if;

  select * into v_row from public.locations
  where id = p_location and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;

  -- The latest event for this location must be a seal, otherwise
  -- there is nothing to break.
  select * into v_last from public.location_seals
  where org_id = p_org and location_id = p_location
  order by created_at desc, id desc
  limit 1;
  if not found or v_last.event_type <> 'seal' then
    return jsonb_build_object('ok', false, 'error', 'no_current_seal');
  end if;

  insert into public.location_seals (org_id, location_id, event_type, reason, actor_id)
  values (p_org, p_location, 'break', trim(p_reason), p_caller)
  returning id into v_id;

  update public.locations set needs_restock = true
  where id = p_location and org_id = p_org;

  return jsonb_build_object('ok', true, 'seal_event_id', v_id);
end;
$$;

grant execute on function public.break_seal(uuid, uuid, text, uuid) to authenticated, service_role;
revoke execute on function public.break_seal(uuid, uuid, text, uuid) from anon;

-- set_sealable: admin of the org. Toggles the sealable flag on
-- the location. A location with an existing seal history may
-- still be unflagged (the history stays append-only).
create or replace function public.set_sealable(
  p_org uuid, p_location uuid, p_sealable boolean, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.locations%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;

  select * into v_row from public.locations
  where id = p_location and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;

  update public.locations set sealable = p_sealable
  where id = p_location and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.set_sealable(uuid, uuid, boolean, uuid) to authenticated, service_role;
revoke execute on function public.set_sealable(uuid, uuid, boolean, uuid) from anon;
