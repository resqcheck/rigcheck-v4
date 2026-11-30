-- ============================================================
-- Slice 03: hard-tracked stock + movement log.
--
--   stock: one row per (item, location, lot, expiration) with the
--   current on-hand quantity, plus manufacturer + distributor
--   provenance for the tracked stock at that lot.
--
--   stock_movements: the append-only ledger. Every add / move /
--   remove writes one row; stock row quantities are only ever
--   written by the three RPCs, in the same transaction as the
--   movement row. Corrections are new rows, never edits.
--
-- Reads: RLS — every member of the org reads stock + movements
-- (same is_org_member pattern as locations). Writes: DML revoked
-- from anon, authenticated AND service_role; all writes flow
-- through the three admin-gated RPCs below, run as postgres with
-- RLS forced on (admin write policies).
--
--   add_stock(org, item_id, location_id, manufacturer, distributor,
--     lot, expiration, quantity, p_caller)
--     Item + location must exist in the org; quantity >= 1;
--     serialized items are exactly 1. Merges into an existing
--     stock row (same item+location+lot+expiration) or creates a
--     new one, and writes one 'add' movement row.
--
--   move_stock(org, from_location, to_location, item_id, quantity,
--     lot, expiration, p_caller)
--     Lot and expiration travel with the move (they identify the
--     stock row). Refused when it would move more than on hand
--     at the source, or when the source row has no matching
--     lot/expiration.
--
--   remove_stock(org, location_id, item_id, quantity, reason,
--     lot, expiration, p_caller)
--     reason in (expired, used, damaged, other). Refused when it
--     would remove more than on hand.
--
-- inventory_view: the read-time view every stock-listing screen
-- uses. Joins stock to its item and the full location path, and
-- computes days_until_expiration at read time — it is never
-- stored. security_invoker so table RLS still applies.
-- ============================================================

create table if not exists public.stock (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  item_id uuid not null,
  location_id uuid not null references public.locations(id) on delete cascade,
  manufacturer text,
  distributor text,
  lot text,
  expiration date,
  quantity int not null check (quantity >= 0),
  created_at timestamptz not null default now(),
  unique (org_id, item_id, location_id, lot, expiration)
);

alter table public.stock add constraint stock_quantity_nonneg
  check (quantity >= 0);

create index if not exists stock_org_idx on public.stock (org_id);
create index if not exists stock_item_idx on public.stock (org_id, item_id);
create index if not exists stock_location_idx on public.stock (location_id);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  stock_id uuid references public.stock(id) on delete set null,
  item_id uuid not null,
  location_id uuid not null references public.locations(id) on delete cascade,
  type text not null check (type in ('add','move_in','move_out','remove')),
  quantity int not null check (quantity >= 1),
  reason text,
  lot text,
  expiration date,
  manufacturer text,
  created_at timestamptz not null default now(),
  actor_id uuid
);

alter table public.stock_movements add constraint stock_movements_remove_needs_reason
  check (type <> 'remove' or (reason in ('expired','used','damaged','other') and length(trim(reason)) >= 1));

create index if not exists stock_movements_org_idx on public.stock_movements (org_id);
create index if not exists stock_movements_stock_idx on public.stock_movements (stock_id);
create index if not exists stock_movements_item_idx on public.stock_movements (org_id, item_id);

-- Grants: same pattern as slices 01-02 — no table DML for the app
-- roles; every write goes through an RPC.
grant select on public.stock to authenticated;
revoke insert, update, delete on public.stock from anon, authenticated;
revoke insert, update, delete on public.stock from service_role;

grant select on public.stock_movements to authenticated;
revoke insert, update, delete on public.stock_movements from anon, authenticated;
revoke insert, update, delete on public.stock_movements from service_role;

-- RLS: read-all-members / write-admin, same shape as locations.
alter table public.stock enable row level security;
alter table public.stock force row level security;
drop policy if exists stock_member_read on public.stock;
create policy stock_member_read on public.stock
for select to authenticated
using (public.is_org_member(org_id));
drop policy if exists stock_admin_write on public.stock;
create policy stock_admin_write on public.stock
for all to authenticated
using (public.is_active_admin(org_id, auth.uid()))
with check (public.is_active_admin(org_id, auth.uid()));

alter table public.stock_movements enable row level security;
alter table public.stock_movements force row level security;
drop policy if exists stock_movements_member_read on public.stock_movements;
create policy stock_movements_member_read on public.stock_movements
for select to authenticated
using (public.is_org_member(org_id));
drop policy if exists stock_movements_admin_write on public.stock_movements;
create policy stock_movements_admin_write on public.stock_movements
for all to authenticated
using (public.is_active_admin(org_id, auth.uid()))
with check (public.is_active_admin(org_id, auth.uid()));

-- ============================================================
-- inventory_view: item + full location path + days-until-
-- expiration, computed at read time. security_invoker so the
-- underlying table RLS (member read) still applies; permission
-- gates live on the stock / items / locations tables, not here.
-- ============================================================
create or replace view public.inventory_view
with (security_invoker = true) as
with recursive loc_path (id, path, depth) as (
  select l.id, l.name::text, 0
  from public.locations l where l.parent_id is null
  union all
  select c.id, p.path || ' / ' || c.name, p.depth + 1
  from public.locations c
  join loc_path p on c.parent_id = p.id
  where p.depth < 30
)
select
  s.id as stock_id,
  s.org_id,
  s.item_id,
  i.name as item_name,
  i.category,
  i.unit,
  i.serialized,
  i.serial_number,
  i.assigned_name,
  s.location_id,
  l.name as location_name,
  lp.path as location_path,
  s.manufacturer,
  s.distributor,
  s.lot,
  s.expiration,
  s.quantity,
  -- Days until expiration, computed at read time, never stored:
  -- null when the item does not track expiration or has no date.
  case when i.tracks_expiration and s.expiration is not null
    then (s.expiration - current_date)::int
    else null
  end as days_until_expiration
from public.stock s
join public.items i on i.id = s.item_id and i.org_id = s.org_id
join public.locations l on l.id = s.location_id and l.org_id = s.org_id
join loc_path lp on lp.id = s.location_id
order by lp.path, i.name, s.lot, s.expiration;

grant select on public.inventory_view to authenticated;
revoke select on public.inventory_view from anon;

-- ============================================================
-- Stock write RPCs. The app calls them with the service-role
-- client and passes p_caller = the acting admin's user id. The
-- admin gate still enforces admin-only; each function writes its
-- stock_movements row and updates stock in one transaction, and
-- returns a status object instead of raising.
-- ============================================================

-- add_stock: admin of the org. Item and location must exist in
-- the org; quantity >= 1; serialized items are exactly 1. Merges
-- into the existing stock row for (item, location, lot, expiry)
-- or creates a new one, and writes one 'add' movement row.
create or replace function public.add_stock(
  p_org uuid, p_item uuid, p_location uuid,
  p_manufacturer text, p_distributor text, p_lot text,
  p_expiration date, p_quantity int, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_item public.items%rowtype;
  v_stock public.stock%rowtype;
  v_new_id uuid;
  v_mov public.stock_movements%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if p_quantity is null or p_quantity < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_quantity');
  end if;

  select * into v_item from public.items
  where id = p_item and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'item_not_found');
  end if;

  if not exists (
    select 1 from public.locations where id = p_location and org_id = p_org
  ) then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;

  if v_item.serialized and p_quantity <> 1 then
    return jsonb_build_object('ok', false, 'error', 'serialized_qty_must_be_one');
  end if;

  -- Merge into the existing stock row for this item+location+
  -- lot+expiration, or create the row. NULL lot/expiration mean
  -- "the item does not track them" and match only NULLs.
  select * into v_stock from public.stock
  where org_id = p_org and item_id = p_item and location_id = p_location
    and lot is not distinct from p_lot
    and expiration is not distinct from p_expiration
  for update;

  if found then
    update public.stock
    set quantity = quantity + p_quantity,
        manufacturer = case when coalesce(p_manufacturer, '') = '' then manufacturer else p_manufacturer end,
        distributor = case when coalesce(p_distributor, '') = '' then distributor else p_distributor end
    where id = v_stock.id;
    v_new_id := v_stock.id;
  else
    insert into public.stock (
      org_id, item_id, location_id, manufacturer, distributor,
      lot, expiration, quantity
    ) values (
      p_org, p_item, p_location,
      case when trim(coalesce(p_manufacturer, '')) = '' then null else trim(p_manufacturer) end,
      case when trim(coalesce(p_distributor, '')) = '' then null else trim(p_distributor) end,
      p_lot, p_expiration, p_quantity
    )
    returning id into v_new_id;
  end if;

  insert into public.stock_movements (
    org_id, stock_id, item_id, location_id, type, quantity,
    reason, lot, expiration, manufacturer, actor_id
  ) values (
    p_org, v_new_id, p_item, p_location, 'add', p_quantity,
    null,
    p_lot, p_expiration,
    case when trim(coalesce(p_manufacturer, '')) = '' then null else trim(p_manufacturer) end,
    p_caller
  )
  returning * into v_mov;

  return jsonb_build_object(
    'ok', true, 'movement_id', v_mov.id, 'stock_id', v_new_id
  );
end;
$$;

grant execute on function public.add_stock(uuid, uuid, uuid, text, text, text, date, integer, uuid) to authenticated, service_role;
revoke execute on function public.add_stock(uuid, uuid, uuid, text, text, text, date, integer, uuid) from anon;

-- move_stock: admin of the org. Lot and expiration travel with
-- the move — they identify the source stock row. Refused when the
-- source row has no matching lot/expiration, or when it would move
-- more than on hand. One 'move_out' row at the source, one
-- 'move_in' row at the destination, stock updated in between:
-- all of it in this one transaction.
create or replace function public.move_stock(
  p_org uuid, p_item uuid, p_from uuid, p_to uuid,
  p_quantity int, p_lot text, p_expiration date, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_item public.items%rowtype;
  v_src public.stock%rowtype;
  v_dst public.stock%rowtype;
  v_dst_id uuid;
  v_dst_found boolean;
  v_out public.stock_movements%rowtype;
  v_in public.stock_movements%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if p_quantity is null or p_quantity < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_quantity');
  end if;
  if p_from = p_to then
    return jsonb_build_object('ok', false, 'error', 'same_location');
  end if;

  select * into v_item from public.items
  where id = p_item and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'item_not_found');
  end if;

  if not exists (
    select 1 from public.locations where id = p_to and org_id = p_org
  ) then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;

  select * into v_src from public.stock
  where org_id = p_org and item_id = p_item and location_id = p_from
    and lot is not distinct from p_lot
    and expiration is not distinct from p_expiration
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_stock_at_source');
  end if;

  if v_src.quantity < p_quantity then
    return jsonb_build_object('ok', false, 'error', 'insufficient_stock');
  end if;

  update public.stock set quantity = quantity - p_quantity
  where id = v_src.id;

  v_dst_found := false;
  select * into v_dst from public.stock
  where org_id = p_org and item_id = p_item and location_id = p_to
    and lot is not distinct from p_lot
    and expiration is not distinct from p_expiration
  for update;
  v_dst_found := found;

  if v_dst_found then
    update public.stock set quantity = quantity + p_quantity
    where id = v_dst.id;
    v_dst_id := v_dst.id;
  else
    insert into public.stock (
      org_id, item_id, location_id, manufacturer, distributor,
      lot, expiration, quantity
    ) values (
      p_org, p_item, p_to, v_src.manufacturer, v_src.distributor,
      p_lot, p_expiration, p_quantity
    )
    returning id into v_dst_id;
  end if;

  insert into public.stock_movements (
    org_id, stock_id, item_id, location_id, type, quantity,
    reason, lot, expiration, actor_id
  ) values (
    p_org, v_src.id, p_item, p_from, 'move_out', p_quantity,
    null, p_lot, p_expiration, p_caller
  )
  returning * into v_out;

  insert into public.stock_movements (
    org_id, stock_id, item_id, location_id, type, quantity,
    reason, lot, expiration, actor_id
  ) values (
    p_org,
    v_dst_id,
    p_item, p_to, 'move_in', p_quantity,
    null, p_lot, p_expiration, p_caller
  )
  returning * into v_in;

  return jsonb_build_object(
    'ok', true, 'movement_out_id', v_out.id, 'movement_in_id', v_in.id
  );
end;
$$;

grant execute on function public.move_stock(uuid, uuid, uuid, uuid, integer, text, date, uuid) to authenticated, service_role;
revoke execute on function public.move_stock(uuid, uuid, uuid, uuid, integer, text, date, uuid) from anon;

-- remove_stock: admin of the org. reason in (expired, used,
-- damaged, other). Refused when it would remove more than on hand
-- at that location for the matching lot/expiration. When the row
-- reaches zero the stock row is deleted (its movement history
-- stays); otherwise the quantity drops in place.
create or replace function public.remove_stock(
  p_org uuid, p_item uuid, p_location uuid,
  p_quantity int, p_reason text, p_lot text, p_expiration date,
  p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_item public.items%rowtype;
  v_row public.stock%rowtype;
  v_mov public.stock_movements%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if p_quantity is null or p_quantity < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_quantity');
  end if;
  if p_reason not in ('expired','used','damaged','other') then
    return jsonb_build_object('ok', false, 'error', 'bad_reason');
  end if;

  select * into v_item from public.items
  where id = p_item and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'item_not_found');
  end if;

  if v_item.serialized and p_quantity <> 1 then
    return jsonb_build_object('ok', false, 'error', 'serialized_qty_must_be_one');
  end if;

  select * into v_row from public.stock
  where org_id = p_org and item_id = p_item and location_id = p_location
    and lot is not distinct from p_lot
    and expiration is not distinct from p_expiration
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_stock_at_location');
  end if;

  if v_row.quantity < p_quantity then
    return jsonb_build_object('ok', false, 'error', 'insufficient_stock');
  end if;

  insert into public.stock_movements (
    org_id, stock_id, item_id, location_id, type, quantity,
    reason, lot, expiration, actor_id
  ) values (
    p_org, v_row.id, p_item, p_location, 'remove', p_quantity,
    p_reason, p_lot, p_expiration, p_caller
  )
  returning * into v_mov;

  if v_row.quantity = p_quantity then
    delete from public.stock where id = v_row.id;
    update public.stock_movements set stock_id = null
    where id = v_mov.id;
    return jsonb_build_object('ok', true, 'movement_id', v_mov.id, 'quantity_left', 0);
  end if;

  update public.stock set quantity = quantity - p_quantity
  where id = v_row.id;
  return jsonb_build_object(
    'ok', true, 'movement_id', v_mov.id,
    'quantity_left', v_row.quantity - p_quantity
  );
end;
$$;

grant execute on function public.remove_stock(uuid, uuid, uuid, integer, text, text, date, uuid) to authenticated, service_role;
revoke execute on function public.remove_stock(uuid, uuid, uuid, integer, text, text, date, uuid) from anon;
