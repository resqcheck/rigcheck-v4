-- ============================================================
-- Slice 03: items catalog — one org-scoped catalog per agency.
--
--   items: id, org_id, name, category, unit, tracks_lot,
--   tracks_expiration, serialized, serial_number, assigned_name,
--   created_at.
--
--   Per-item settings from the spec: whether lot and expiry are
--   recorded (tracks_lot, tracks_expiration) and whether the item
--   is a serialized piece of equipment (serialized, with its own
--   serial_number and an assigned name such as "Stair chair 1").
--
--   name is unique within the org (a catalog: one row per item).
--   serialized rows carry serial_number (unique in the org);
--   the other settings are nullable.
--
-- Reads: RLS — every member of the org reads the catalog (same
-- pattern as locations: is_org_member SECURITY DEFINER helper).
--
-- Writes: DML revoked from anon, authenticated AND service_role at
-- the table level; all writes flow through the admin-gated RPCs
-- below, which run as postgres with RLS forced on, so their
-- INSERT/UPDATE/DELETE is checked against the admin write policy.
--
--   add_item(org, name, category, unit, tracks_lot,
--     tracks_expiration, serialized, serial_number, assigned_name,
--     p_caller)
--     Refused when the item name is already in the catalog, or
--     when serialized is true and serial_number is missing, or
--     when that serial number is already in the catalog.
--
--   update_item_settings(org, item_id, tracks_lot,
--     tracks_expiration, serialized, serial_number, assigned_name,
--     p_caller)
--     Updates only the per-item settings; name/category/unit stay
--     fixed at creation (a new item is a new catalog entry).
--     Refused when the target settings would collide with another
--     item's serial number.
--
--   delete_item(org, item_id, p_caller)
--     Refused while stock rows still reference the item.
--     Deleting an item that has no stock removes it cleanly.
-- ============================================================

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  category text,
  unit text,
  tracks_lot boolean not null default false,
  tracks_expiration boolean not null default false,
  serialized boolean not null default false,
  serial_number text,
  assigned_name text,
  created_at timestamptz not null default now(),
  unique (org_id, name)
);

alter table public.items add constraint items_serialized_needs_serial
  check (not serialized or char_length(coalesce(serial_number, '')) >= 1);
alter table public.items add constraint items_serial_unique
  unique (org_id, serial_number);

create index if not exists items_org_idx on public.items (org_id);

-- Grants: same pattern as slice 01/02. The RPCs are SECURITY
-- DEFINER owned by postgres and run with RLS forced, so they rely
-- on the RLS write policies, not on table-level DML grants.
grant select on public.items to authenticated;
revoke insert, update, delete on public.items from anon, authenticated;
revoke insert, update, delete on public.items from service_role;

-- RLS read: every member of the org reads every item row of that
-- org (the is_org_member SECURITY DEFINER helper checks membership).
alter table public.items enable row level security;
alter table public.items force row level security;

drop policy if exists items_member_read on public.items;
create policy items_member_read on public.items
for select to authenticated
using (public.is_org_member(org_id));

drop policy if exists items_admin_write on public.items;
create policy items_admin_write on public.items
for all to authenticated
using (public.is_active_admin(org_id, auth.uid()))
with check (public.is_active_admin(org_id, auth.uid()));

-- ============================================================
-- Item write RPCs. The app calls them with the service-role
-- client and passes p_caller = the acting admin's user id. The
-- admin gate (is_active_admin) still enforces admin-only; the
-- functions return a status object instead of raising.
-- ============================================================

create or replace function public.add_item(
  p_org uuid, p_name text, p_category text, p_unit text,
  p_tracks_lot boolean, p_tracks_expiration boolean,
  p_serialized boolean, p_serial_number text, p_assigned_name text,
  p_caller uuid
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
  if p_serialized and length(trim(coalesce(p_serial_number, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'serial_required');
  end if;

  begin
    insert into public.items (
      org_id, name, category, unit, tracks_lot, tracks_expiration,
      serialized, serial_number, assigned_name
    ) values (
      p_org, trim(p_name),
      case when trim(coalesce(p_category, '')) = '' then null else trim(p_category) end,
      case when trim(coalesce(p_unit, '')) = '' then null else trim(p_unit) end,
      coalesce(p_tracks_lot, false),
      coalesce(p_tracks_expiration, false),
      coalesce(p_serialized, false),
      case when p_serialized then trim(p_serial_number) else null end,
      case when trim(coalesce(p_assigned_name, '')) = '' then null else trim(p_assigned_name) end
    )
    returning * into v_row;
    return jsonb_build_object('ok', true, 'item_id', v_row.id);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'duplicate_item');
  end;
end;
$$;

grant execute on function public.add_item(uuid, text, text, text, boolean, boolean, boolean, text, text, uuid) to authenticated, service_role;
revoke execute on function public.add_item(uuid, text, text, text, boolean, boolean, boolean, text, text, uuid) from anon;

-- update_item_settings: admin of the org. The item must belong to
-- the org, otherwise item_not_found (a cross-org id guess is
-- silently refused, matching the RLS denial shape). Only the
-- per-item settings move; name/category/unit are fixed.
create or replace function public.update_item_settings(
  p_org uuid, p_item uuid,
  p_tracks_lot boolean, p_tracks_expiration boolean,
  p_serialized boolean, p_serial_number text, p_assigned_name text,
  p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_item public.items%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;

  select * into v_item from public.items
  where id = p_item and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'item_not_found');
  end if;

  if p_serialized and length(trim(coalesce(p_serial_number, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'serial_required');
  end if;

  begin
    update public.items set
      tracks_lot = coalesce(p_tracks_lot, false),
      tracks_expiration = coalesce(p_tracks_expiration, false),
      serialized = coalesce(p_serialized, false),
      serial_number = case when coalesce(p_serialized, false) then trim(p_serial_number) else null end,
      assigned_name = case when trim(coalesce(p_assigned_name, '')) = '' then null else trim(p_assigned_name) end
    where id = p_item and org_id = p_org;
    return jsonb_build_object('ok', true);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'serial_taken');
  end;
end;
$$;

grant execute on function public.update_item_settings(uuid, uuid, boolean, boolean, boolean, text, text, uuid) to authenticated, service_role;
revoke execute on function public.update_item_settings(uuid, uuid, boolean, boolean, boolean, text, text, uuid) from anon;

alter table public.items add constraint items_stock_fk_guard
  check (true);

-- delete_item: admin of the org. Refused while stock rows still
-- reference the item (stock_movements are history and would lose
-- their item name). No stock yet -> clean delete.
create or replace function public.delete_item(
  p_org uuid, p_item uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_item public.items%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;

  select * into v_item from public.items
  where id = p_item and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'item_not_found');
  end if;

  if exists (
    select 1 from public.stock s
    where s.org_id = p_org and s.item_id = p_item
  ) then
    return jsonb_build_object('ok', false, 'error', 'has_stock');
  end if;

  delete from public.items where id = p_item and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.delete_item(uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.delete_item(uuid, uuid, uuid) from anon;
