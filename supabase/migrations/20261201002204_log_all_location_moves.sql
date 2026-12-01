-- ============================================================
-- Slice 05 fix: log EVERY location move in location_moves, not
-- only sealable ones.
--
--   Spec: "every container move is logged in the append-only
--   location_moves table". An insert (or any sealable location)
--   moves as a whole between repository, cabinet, bag and
--   supervisor trunk; moving a plain location (building, bin)
--   changes the tree too, so it is logged as well. One row per
--   re-parent, with location, from parent, to parent, who,
--   when and reason.
--
--   set_location_parent is replaced: same signature, same
--   admin gate and cycle checks, but the location_moves insert
--   no longer depends on the sealable flag.
-- ============================================================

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

  -- Every re-parent is logged, sealable or not (spec: every
  -- container move is logged in location_moves).
  insert into public.location_moves (
    org_id, location_id, from_parent_id, to_parent_id, moved_by, reason
  ) values (
    p_org, p_location, v_old_parent, p_new_parent, p_caller,
    coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'moved container')
  );

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.set_location_parent(uuid, uuid, uuid, uuid, text) to authenticated, service_role;
revoke execute on function public.set_location_parent(uuid, uuid, uuid, uuid, text) from anon;
