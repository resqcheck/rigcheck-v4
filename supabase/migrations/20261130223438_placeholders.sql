-- ============================================================
-- Slice 04: placeholder items + either-or slots at a location.
--
--   location_placeholders: "supposed to be here: 4 NRB" — an
--   expected quantity at a location, not hard-tracked stock. No
--   lots, no movements, nothing deducts.
--
--   location_slots: an either-or slot at a location
--   ("Scoop or Reeves: 1") with an expected quantity.
--
--   slot_allowed_items: the list of items that may satisfy the
--   slot (one row per allowed item).
--
--   location_slots.current_item: which allowed item is currently
--   there (nullable); set by hand for now, checks will set it
--   later.
--
-- Reads: RLS — every member of the org reads the three tables
-- (is_org_member, same pattern as stock). Writes: DML revoked
-- from anon, authenticated AND service_role; all writes flow
-- through the admin-gated RPCs below.
--
--   add_placeholder(org, location_id, item_id, quantity, p_caller)
--   delete_placeholder(org, placeholder_id, p_caller)
--   add_slot(org, location_id, quantity, allowed_item_ids[], p_caller)
--   update_slot(org, slot_id, quantity, allowed_item_ids[], p_caller)
--   set_slot_item(org, slot_id, current_item_id, p_caller)
--   delete_slot(org, slot_id, p_caller)
-- ============================================================

create table if not exists public.location_placeholders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  item_id uuid not null,
  expected_quantity int not null,
  created_at timestamptz not null default now(),
  constraint location_placeholders_quantity_positive check (expected_quantity >= 1)
);

create index if not exists location_placeholders_org_idx on public.location_placeholders (org_id);
create index if not exists location_placeholders_location_idx on public.location_placeholders (location_id);
create index if not exists location_placeholders_item_idx on public.location_placeholders (item_id);

create table if not exists public.location_slots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  expected_quantity int not null,
  current_item uuid,
  created_at timestamptz not null default now(),
  constraint location_slots_quantity_positive check (expected_quantity >= 1)
);

alter table public.location_slots add constraint location_slots_current_item_fk
  foreign key (current_item) references public.items (id) on delete set null;

create index if not exists location_slots_org_idx on public.location_slots (org_id);
create index if not exists location_slots_location_idx on public.location_slots (location_id);

create table if not exists public.slot_allowed_items (
  slot_id uuid not null references public.location_slots(id) on delete cascade,
  item_id uuid not null,
  primary key (slot_id, item_id)
);

create index if not exists slot_allowed_items_item_idx on public.slot_allowed_items (item_id);

-- RLS: read-all-members / write-admin, same shape as stock.
alter table public.location_placeholders enable row level security;
alter table public.location_placeholders force row level security;
drop policy if exists location_placeholders_member_read on public.location_placeholders;
create policy location_placeholders_member_read on public.location_placeholders
  for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists location_placeholders_admin_write on public.location_placeholders;
create policy location_placeholders_admin_write on public.location_placeholders
  for all to authenticated
  using (public.is_active_admin(org_id, auth.uid()))
  with check (public.is_active_admin(org_id, auth.uid()));

alter table public.location_slots enable row level security;
alter table public.location_slots force row level security;
drop policy if exists location_slots_member_read on public.location_slots;
create policy location_slots_member_read on public.location_slots
  for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists location_slots_admin_write on public.location_slots;
create policy location_slots_admin_write on public.location_slots
  for all to authenticated
  using (public.is_active_admin(org_id, auth.uid()))
  with check (public.is_active_admin(org_id, auth.uid()));

-- slot_allowed_items carries no org_id column of its own; the
-- owning slot is org-scoped. Its read gate is the slot's
-- membership, so the policy checks through the slot.
alter table public.slot_allowed_items enable row level security;
alter table public.slot_allowed_items force row level security;
drop policy if exists slot_allowed_items_member_read on public.slot_allowed_items;
create policy slot_allowed_items_member_read on public.slot_allowed_items
  for select to authenticated
  using (exists (
    select 1 from public.location_slots s
    where s.id = slot_allowed_items.slot_id and public.is_org_member(s.org_id)
  ));
drop policy if exists slot_allowed_items_admin_write on public.slot_allowed_items;
create policy slot_allowed_items_admin_write on public.slot_allowed_items
  for all to authenticated
  using (exists (
    select 1 from public.location_slots s
    where s.id = slot_allowed_items.slot_id and public.is_active_admin(s.org_id, auth.uid())
  ))
  with check (exists (
    select 1 from public.location_slots s
    where s.id = slot_allowed_items.slot_id and public.is_active_admin(s.org_id, auth.uid())
  ));

-- Grants: same pattern as slices 02-03. The RPCs are SECURITY
-- DEFINER owned by postgres and run with RLS forced on, so they
-- rely on the RLS write policies, not on table-level DML grants.
grant select on public.location_placeholders, public.location_slots, public.slot_allowed_items to authenticated;
revoke insert, update, delete on public.location_placeholders from anon, authenticated, service_role;
revoke insert, update, delete on public.location_slots from anon, authenticated, service_role;
revoke insert, update, delete on public.slot_allowed_items from anon, authenticated, service_role;
revoke select on public.location_placeholders, public.location_slots, public.slot_allowed_items from anon;
-- ============================================================
-- Placeholder RPCs. The app calls them with the service-role
-- client and passes p_caller = the acting admin's user id. The
-- admin gate still enforces admin-only; each returns a status
-- object instead of raising.
-- ============================================================

-- add_placeholder: admin of the org. Location and item must
-- belong to the org; quantity >= 1.
create or replace function public.add_placeholder(
  p_org uuid, p_location uuid, p_item uuid, p_quantity int, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_id uuid;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if p_quantity is null or p_quantity < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_quantity');
  end if;
  if not exists (select 1 from public.locations where id = p_location and org_id = p_org) then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;
  if not exists (select 1 from public.items where id = p_item and org_id = p_org) then
    return jsonb_build_object('ok', false, 'error', 'item_not_found');
  end if;

  insert into public.location_placeholders (org_id, location_id, item_id, expected_quantity)
  values (p_org, p_location, p_item, p_quantity)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'placeholder_id', v_id);
end;
$$;

grant execute on function public.add_placeholder(uuid, uuid, uuid, integer, uuid) to authenticated, service_role;
revoke execute on function public.add_placeholder(uuid, uuid, uuid, integer, uuid) from anon;

-- delete_placeholder: admin of the org.
create or replace function public.delete_placeholder(
  p_org uuid, p_placeholder uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.location_placeholders%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;

  select * into v_row from public.location_placeholders
  where id = p_placeholder and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'placeholder_not_found');
  end if;

  delete from public.location_placeholders where id = p_placeholder and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.delete_placeholder(uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.delete_placeholder(uuid, uuid, uuid) from anon;

-- add_slot: admin of the org. The slot needs a quantity >= 1 and
-- at least one allowed item; every allowed item must belong to
-- the org (an empty or unknown list is refused before anything is
-- written). The slot starts with current_item = NULL.
create or replace function public.add_slot(
  p_org uuid, p_location uuid, p_quantity int, p_allowed_items uuid[], p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_slot uuid;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if p_quantity is null or p_quantity < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_quantity');
  end if;
  if not exists (select 1 from public.locations where id = p_location and org_id = p_org) then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;
  if coalesce(array_length(p_allowed_items, 1), 0) < 1 then
    return jsonb_build_object('ok', false, 'error', 'no_allowed_items');
  end if;
  if exists (
    select 1 from (select unnest(p_allowed_items) as x) a
    where not exists (select 1 from public.items i where i.id = a.x and i.org_id = p_org)
  ) then
    return jsonb_build_object('ok', false, 'error', 'item_not_found');
  end if;

  insert into public.location_slots (org_id, location_id, expected_quantity)
  values (p_org, p_location, p_quantity)
  returning id into v_slot;

  insert into public.slot_allowed_items (slot_id, item_id)
  select v_slot, item from (select distinct unnest(p_allowed_items) as item) t;

  return jsonb_build_object('ok', true, 'slot_id', v_slot);
end;
$$;

grant execute on function public.add_slot(uuid, uuid, integer, uuid[], uuid) to authenticated, service_role;
revoke execute on function public.add_slot(uuid, uuid, integer, uuid[], uuid) from anon;

-- update_slot: admin of the org. Replaces the allowed-item list
-- (and updates the quantity). If the slot's current item is no
-- longer in the new list it is cleared, so the slot never points
-- at an item it does not allow.
create or replace function public.update_slot(
  p_org uuid, p_slot uuid, p_quantity int, p_allowed_items uuid[], p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_slot public.location_slots%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if p_quantity is null or p_quantity < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_quantity');
  end if;
  if coalesce(array_length(p_allowed_items, 1), 0) < 1 then
    return jsonb_build_object('ok', false, 'error', 'no_allowed_items');
  end if;

  select * into v_slot from public.location_slots
  where id = p_slot and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'slot_not_found');
  end if;

  if exists (
    select 1 from (select unnest(p_allowed_items) as x) a
    where not exists (select 1 from public.items i where i.id = a.x and i.org_id = p_org)
  ) then
    return jsonb_build_object('ok', false, 'error', 'item_not_found');
  end if;

  update public.location_slots set expected_quantity = p_quantity
  where id = p_slot and org_id = p_org;

  delete from public.slot_allowed_items where slot_id = p_slot;
  insert into public.slot_allowed_items (slot_id, item_id)
  select p_slot, item from (select distinct unnest(p_allowed_items) as item) t;

  if v_slot.current_item is not null and not (v_slot.current_item = any (p_allowed_items)) then
    update public.location_slots set current_item = null
    where id = p_slot and org_id = p_org;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.update_slot(uuid, uuid, integer, uuid[], uuid) to authenticated, service_role;
revoke execute on function public.update_slot(uuid, uuid, integer, uuid[], uuid) from anon;

-- set_slot_item: admin of the org. Records which allowed item is
-- currently in the slot, set by hand for now (checks will call
-- this later). p_current_item NULL clears it; a non-null id must
-- be in the slot's allowed list.
create or replace function public.set_slot_item(
  p_org uuid, p_slot uuid, p_current_item uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_slot public.location_slots%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;

  select * into v_slot from public.location_slots
  where id = p_slot and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'slot_not_found');
  end if;

  if p_current_item is not null then
    if not exists (select 1 from public.items i where i.id = p_current_item and i.org_id = p_org) then
      return jsonb_build_object('ok', false, 'error', 'item_not_found');
    end if;
    if not exists (
      select 1 from public.slot_allowed_items
      where slot_id = p_slot and item_id = p_current_item
    ) then
      return jsonb_build_object('ok', false, 'error', 'item_not_allowed');
    end if;
  end if;

  update public.location_slots set current_item = p_current_item
  where id = p_slot and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.set_slot_item(uuid, uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.set_slot_item(uuid, uuid, uuid, uuid) from anon;

-- delete_slot: admin of the org. The allowed-item rows cascade
-- with the slot.
create or replace function public.delete_slot(
  p_org uuid, p_slot uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.location_slots%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;

  select * into v_row from public.location_slots
  where id = p_slot and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'slot_not_found');
  end if;

  delete from public.location_slots where id = p_slot and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.delete_slot(uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.delete_slot(uuid, uuid, uuid) from anon;

revoke select on public.location_placeholders, public.location_slots, public.slot_allowed_items from anon;
