-- ============================================================
-- Slice 05 (migration 2): container moves log + sealable flag
-- on add_location + clone_location copies the flag.
--
--   set_location_parent now writes one location_moves row when
--   the moved location is sealable (a container). Plain locations
--   are not logged. The log row records the location, from
--   parent, to parent, who, when and reason.
--
--   add_location accepts an optional p_sealable flag so an admin
--   can mark a new location sealable at creation time.
--
--   clone_location copies the sealable flag (never the seal
--   numbers, never needs_restock — a copy starts fresh).
-- ============================================================

drop function if exists public.add_location(uuid, text, text, uuid, uuid);

create or replace function public.add_location(
  p_org uuid, p_name text, p_type text, p_parent uuid, p_caller uuid,
  p_sealable boolean default false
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
    insert into public.locations (org_id, parent_id, name, type, sealable)
    values (p_org, p_parent, trim(p_name), p_type, coalesce(p_sealable, false))
    returning * into v_row;
    return jsonb_build_object('ok', true, 'location_id', v_row.id);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'unique_violation');
  end;
end;
$$;

grant execute on function public.add_location(uuid, text, text, uuid, uuid, boolean) to authenticated, service_role;
revoke execute on function public.add_location(uuid, text, text, uuid, uuid, boolean) from anon;

-- set_location_parent: when the moved location is sealable, write
-- one location_moves row in the same transaction.
create or replace function public.set_location_parent(
  p_org uuid, p_location uuid, p_new_parent uuid, p_caller uuid,
  p_reason text default null
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row record;
  v_cycle uuid;
  v_old_parent uuid;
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
  v_old_parent := v_row.parent_id;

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

  if v_row.sealable then
    insert into public.location_moves (
      org_id, location_id, from_parent_id, to_parent_id, moved_by, reason
    ) values (
      p_org, p_location, v_old_parent, p_new_parent, p_caller,
      coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'moved container')
    );
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.set_location_parent(uuid, uuid, uuid, uuid, text) to authenticated, service_role;
revoke execute on function public.set_location_parent(uuid, uuid, uuid, uuid, text) from anon;

drop function if exists public.set_location_parent(uuid, uuid, uuid, uuid);

-- clone_location: now copies the sealable flag alongside the
-- location subtree, placeholders and slots. A copy starts fresh:
-- no seal rows, needs_restock = false.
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

  insert into public.locations (org_id, parent_id, name, type, sort_order, sealable)
  values (p_org, p_new_parent, trim(p_new_name), v_root.type, v_root.sort_order, v_root.sealable)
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
    insert into public.locations (org_id, parent_id, name, type, sort_order, sealable)
    select p_org, m.dst, l.name, l.type, l.sort_order, l.sealable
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
