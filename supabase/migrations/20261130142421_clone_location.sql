-- ============================================================
-- Slice 02 (clone step): clone a location's layout.
--
-- One admin-gated RPC copies a whole subtree (names, types,
-- nesting and sort order) as a sibling under a chosen parent.
-- This is the layout part of spec "Cloning" step 1: no stock,
-- seals or checks exist yet, so only the locations rows are
-- copied.
--
-- Duplicate sibling names are refused by the RPC itself (root and per-level
-- checks), not by a table constraint; a failed copy writes nothing.
--
--   clone_location(org, location_id, new_name, new_parent_id, p_caller)
--     Copies the subtree rooted at location_id into a new root
--     named new_name under new_parent_id (NULL = top level).
--     Every copy keeps its name, type and sort_order. Refused
--     when new_name already exists under that parent, or when any
--     copied level would land on a same-name sibling of the
--     destination (checked per level before anything is written).
--     Returns a status object; one transaction, all-or-nothing.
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

  -- Root-level duplicate: the new name already exists under that
  -- parent (the spec requirement). The constraint would catch it
  -- too, but the explicit check gives a clean status code.
  if exists (
    select 1 from public.locations
    where org_id = p_org
      and parent_id is not distinct from p_new_parent
      and name = trim(p_new_name)
  ) then
    return jsonb_build_object('ok', false, 'error', 'duplicate_name');
  end if;

  -- Per-level duplicate check: every source row lands at a known
  -- destination parent (the new parent for the root, the copied
  -- parent for the children). If a same-name sibling already sits
  -- at any destination, refuse before writing one row (a deep-level
  -- clash would otherwise surface as a constraint violation
  -- mid-copy).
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
  -- The copy, level by level. Postgres forbids recursive INSERT and
  -- subquery-INSERT, so each depth is inserted as a plain
  -- set-based INSERT and the source->copy id map is kept in a temp
  -- table for the next pass. All inserts are one transaction:
  -- any violation rolls the whole copy back.
  create temporary table clone_map (src uuid, dst uuid, depth int)
  on commit drop;

  insert into public.locations (org_id, parent_id, name, type, sort_order)
  values (p_org, p_new_parent, trim(p_new_name), v_root.type, v_root.sort_order)
  returning id into v_copy;
  insert into clone_map (src, dst, depth)
  values (p_location, v_copy, 0);

  -- How deep is the source subtree, per group in one recursive CTE
  -- (no nested aggregates).
  with recursive walk (src_id, depth) as (
    select p_location, 0
    union all
    select c.id, w.depth + 1
    from public.locations c
    join walk w on c.parent_id = w.src_id and c.org_id = p_org
  )
  select max(depth) into v_max_depth from walk;

  -- Child passes, one per remaining depth level: insert the source
  -- rows whose parent was copied in the previous pass under the
  -- copied parent, then record the mapping by name within the
  -- copied parent.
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

  select count(*) into v_count from clone_map;

  return jsonb_build_object('ok', true, 'count', v_count);
end;
$$;

grant execute on function public.clone_location(uuid, uuid, text, uuid, uuid) to authenticated, service_role;
revoke execute on function public.clone_location(uuid, uuid, text, uuid, uuid) from anon;
