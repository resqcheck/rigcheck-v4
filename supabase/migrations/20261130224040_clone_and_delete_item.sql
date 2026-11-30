-- ============================================================
-- Slice 04 (migration 2): guard delete_item + update
-- clone_location to copy placeholders and slots.
--
--   delete_item is now refused when the item still appears in
--   any placeholder (location_placeholders.item_id) or in any
--   slot's allowed list (slot_allowed_items.item_id), matching
--   the existing has_stock guard for hard-tracked stock.
--
--   clone_location now also copies, for every cloned location,
--   its placeholders and slots (allowed items travel with the
--   slot, current_item is cleared on the copy since it pointed
--   at the source's context).
-- ============================================================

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

  if exists (
    select 1 from public.location_placeholders p
    where p.org_id = p_org and p.item_id = p_item
  ) then
    return jsonb_build_object('ok', false, 'error', 'placeholder_in_use');
  end if;

  if exists (
    select 1 from public.slot_allowed_items sa
    join public.location_slots s on s.id = sa.slot_id and s.org_id = p_org
    where sa.item_id = p_item
  ) or exists (
    select 1 from public.location_slots s
    where s.org_id = p_org and s.current_item = p_item
  ) then
    return jsonb_build_object('ok', false, 'error', 'slot_in_use');
  end if;

  delete from public.items where id = p_item and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.delete_item(uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.delete_item(uuid, uuid, uuid) from anon;

-- ============================================================
-- clone_location: now copies placeholders and slots in addition
-- to the locations subtree. The location copy loop is unchanged;
-- after the final pass, placeholders and slots are copied row by
-- row using the clone_map for the destination location id. Slot
-- allowed items travel with the slot; current_item is set to NULL
-- on the copy (it pointed at the source's context).
-- ============================================================
create or replace function public.clone_location(
  p_org uuid, p_location uuid, p_new_name text, p_new_parent uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_root record;
  v_count int;
  v_depth int;
  v_max_depth int;
  v_copy uuid;
  v_copy_slot uuid;
  v_slot_rec record;

begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if length(trim(coalesce(p_new_name, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;

  select * into v_root from public.locations
  where id = p_location and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;

  if p_new_parent is not null and not exists (
    select 1 from public.locations where id = p_new_parent and org_id = p_org
  ) then
    return jsonb_build_object('ok', false, 'error', 'parent_not_found');
  end if;

  if exists (
    select 1 from public.locations
    where org_id = p_org
      and parent_id is not distinct from p_new_parent
      and name = trim(p_new_name)
  ) then
    return jsonb_build_object('ok', false, 'error', 'duplicate_name');
  end if;

  if exists (
    with recursive copy_walk (src_id, dst_parent) as (
      select p_location, p_new_parent
      union all
      select c.id, w.src_id
      from public.locations c
      join copy_walk w on c.parent_id = w.src_id and c.org_id = p_org
    )
    select 1 from copy_walk w
    where exists (
      select 1 from public.locations s
      where s.org_id = p_org
        and s.id not in (select src_id from copy_walk)
        and s.parent_id is not distinct from w.dst_parent
        and s.name = case when w.src_id = p_location
                          then trim(p_new_name)
                          else (select l.name from public.locations l where l.id = w.src_id) end
    )
  ) then
    return jsonb_build_object('ok', false, 'error', 'duplicate_name');
  end if;

  create temporary table clone_map (src uuid, dst uuid, depth int)
  on commit drop;

  insert into public.locations (org_id, parent_id, name, type, sort_order)
  values (p_org, p_new_parent, trim(p_new_name), v_root.type, v_root.sort_order)
  returning id into v_copy;
  insert into clone_map (src, dst, depth)
  values (p_location, v_copy, 0);

  with recursive walk (src_id, depth) as (
    select p_location, 0
    union all
    select c.id, w.depth + 1
    from public.locations c
    join walk w on c.parent_id = w.src_id and c.org_id = p_org
  )
  select max(depth) into v_max_depth from walk;

  for v_depth in 1 .. coalesce(v_max_depth, 0) loop
    insert into public.locations (org_id, parent_id, name, type, sort_order)
    select p_org, m.dst, l.name, l.type, l.sort_order
    from public.locations l
    join clone_map m on l.parent_id = m.src and l.org_id = p_org
    where m.depth = v_depth - 1;

    insert into clone_map (src, dst, depth)
    select l.id, c.id, v_depth
    from public.locations l
    join clone_map m on l.parent_id = m.src and l.org_id = p_org
    join public.locations c on c.org_id = p_org and c.parent_id = m.dst and c.name = l.name
    where m.depth = v_depth - 1;
  end loop;

  insert into public.location_placeholders (org_id, location_id, item_id, expected_quantity)
  select p_org, m.dst, p.item_id, p.expected_quantity
  from public.location_placeholders p
  join clone_map m on m.src = p.location_id;

  -- Copy slots, keeping the source order so the allowed-item copy
  -- below can pair source slot n with copy slot n.
  for v_slot_rec in
    select s.id as src_id, m.dst, s.expected_quantity
    from public.location_slots s
    join clone_map m on m.src = s.location_id
    order by s.created_at, s.id
  loop
    insert into public.location_slots (org_id, location_id, expected_quantity, current_item)
    values (p_org, v_slot_rec.dst, v_slot_rec.expected_quantity, null)
    returning id into v_copy_slot;

    insert into public.slot_allowed_items (slot_id, item_id)
    select v_copy_slot, a.item_id
    from public.slot_allowed_items a
    where a.slot_id = v_slot_rec.src_id;
  end loop;

  select count(*) into v_count from clone_map;

  return jsonb_build_object('ok', true, 'count', v_count);
end;
$$;

grant execute on function public.clone_location(uuid, uuid, text, uuid, uuid) to authenticated, service_role;
revoke execute on function public.clone_location(uuid, uuid, text, uuid, uuid) from anon;
