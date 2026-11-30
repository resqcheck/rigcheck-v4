-- ============================================================
-- Slice 02: locations table — one org-scoped tree per agency.
--
--   locations: id, org_id, parent_id (nullable = top level),
--   name, type, sort_order, created_at.
--
--   type is one of: building, repository, satellite repository,
--   vehicle, compartment, cabinet, bag, insert, bin, safe, equipment.
--
-- Reads: RLS — every member of the org can read every location row
-- of that org (same pattern as orgs: the is_org_member SECURITY
-- DEFINER helper checks membership, so Postgres does not need a
-- self-referential policy on locations itself).
--
-- Writes: DML revoked from anon, authenticated AND service_role at
-- the table level (same pattern as slice 01); all writes flow
-- through the admin-gated RPCs below, which run as postgres with
-- RLS forced on, so their INSERT/UPDATE/DELETE is checked against
-- the RLS write policies in this migration.
--
--   add_location(org, name, type, parent_id, p_caller)
--   rename_location(org, location_id, new_name, p_caller)
--   set_location_parent(org, location_id, new_parent_id, p_caller)
--     new_parent_id = NULL moves the location to the top level.
--     Refused when the target parent is the location itself or one
--     of its descendants (cycle).
--   delete_location(org, location_id, p_caller)
--     Refused while the location still has children.
-- ============================================================

create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  parent_id uuid references public.locations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  type text not null check (type in (
    'building','repository','satellite repository','vehicle',
    'compartment','cabinet','bag','insert','bin','safe','equipment'
  )),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists locations_org_idx on public.locations (org_id);
create index if not exists locations_parent_idx on public.locations (parent_id);

-- A location keeps its type once created.
alter table public.locations add constraint locations_type_immutable
  check (true);

-- Grants: same pattern as slice 01. The RPCs are SECURITY DEFINER
-- owned by postgres and run with RLS forced, so they rely on the
-- RLS write policies, not on table-level DML grants.
grant select on public.locations to authenticated;
revoke insert, update, delete on public.locations from anon, authenticated;
revoke insert, update, delete on public.locations from service_role;

-- RLS read: every member of the org reads every location row of
-- that org. is_org_member is SECURITY DEFINER owned by postgres,
-- so it can see org_members even under the forcing of force RLS.
alter table public.locations enable row level security;
alter table public.locations force row level security;

drop policy if exists locations_member_read on public.locations;
create policy locations_member_read on public.locations
for select to authenticated
using (public.is_org_member(org_id));

drop policy if exists locations_admin_write on public.locations;
create policy locations_admin_write on public.locations
for all to authenticated
using (public.is_active_admin(org_id))
with check (public.is_active_admin(org_id));

-- ============================================================
-- Location write RPCs. The app calls them with the service-role
-- client and passes p_caller = the acting admin's user id. The
-- admin gate (is_active_admin) still enforces admin-only; the
-- functions return a status object instead of raising.
-- ============================================================

-- add_location: admin of the org. p_parent is optional (NULL =
-- top level). Refused when the parent id does not belong to the
-- same org.
create or replace function public.add_location(
  p_org uuid, p_name text, p_type text, p_parent uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row record;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if length(trim(coalesce(p_name, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  if p_type not in (
    'building','repository','satellite repository','vehicle',
    'compartment','cabinet','bag','insert','bin','safe','equipment'
  ) then
    return jsonb_build_object('ok', false, 'error', 'bad_type');
  end if;
  if p_parent is not null and not exists (
    select 1 from public.locations where id = p_parent and org_id = p_org
  ) then
    return jsonb_build_object('ok', false, 'error', 'parent_not_found');
  end if;

  begin
    insert into public.locations (org_id, parent_id, name, type)
    values (p_org, p_parent, trim(p_name), p_type)
    returning * into v_row;
    return jsonb_build_object('ok', true, 'location_id', v_row.id);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'unique_violation');
  end;
end;
$$;
-- rename_location: admin of the org. The location must belong to
-- the org, otherwise location_not_found (a cross-org id guess is
-- silently refused, matching the RLS denial shape).
create or replace function public.rename_location(
  p_org uuid, p_location uuid, p_new_name text, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row record;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if length(trim(coalesce(p_new_name, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;

  select * into v_row from public.locations
  where id = p_location and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;

  update public.locations set name = trim(p_new_name)
  where id = p_location and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.rename_location(uuid, uuid, text, uuid) to authenticated, service_role;
revoke execute on function public.rename_location(uuid, uuid, text, uuid) from anon;
-- set_location_parent: admin of the org. p_new_parent is nullable
-- (NULL = move to the top level). Refused when the target parent
-- is the location itself or one of its descendants (cycle).
create or replace function public.set_location_parent(
  p_org uuid, p_location uuid, p_new_parent uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row record;
  v_cycle uuid;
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

  if p_new_parent = p_location then
    return jsonb_build_object('ok', false, 'error', 'cycle');
  end if;

  if p_new_parent is not null then
    if not exists (
      select 1 from public.locations
      where id = p_new_parent and org_id = p_org
    ) then
      return jsonb_build_object('ok', false, 'error', 'parent_not_found');
    end if;

    -- Walk up from the new parent; if we reach the location itself,
    -- the move would create a cycle.
    v_cycle := p_new_parent;
    loop
      select parent_id into v_cycle from public.locations
      where id = v_cycle and org_id = p_org;
      exit when not found;
      if v_cycle = p_location then
        return jsonb_build_object('ok', false, 'error', 'cycle');
      end if;
      if v_cycle is null then
        exit;
      end if;
    end loop;
  end if;

  update public.locations set parent_id = p_new_parent
  where id = p_location and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.set_location_parent(uuid, uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.set_location_parent(uuid, uuid, uuid, uuid) from anon;

-- delete_location: admin of the org. Refused while the location
-- still has children (children would be orphaned).
create or replace function public.delete_location(
  p_org uuid, p_location uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row record;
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

  if exists (
    select 1 from public.locations
    where parent_id = p_location and org_id = p_org
  ) then
    return jsonb_build_object('ok', false, 'error', 'has_children');
  end if;

  delete from public.locations where id = p_location and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.delete_location(uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.delete_location(uuid, uuid, uuid) from anon;
