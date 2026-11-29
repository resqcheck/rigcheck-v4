-- ============================================================
-- RPCs must run under service_role (the only role with DML on
-- org_members). The app calls them with the service-role client and
-- passes p_caller = the acting admin's user id. is_active_admin
-- accepts an explicit p_caller so the admin gate works without a
-- session JWT (service_role has no request.jwt.claim.sub).
-- ============================================================

drop function if exists public.is_active_admin(uuid, uuid);
create or replace function public.is_active_admin(p_org uuid, p_caller uuid) returns boolean
language sql stable security invoker as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org
      and m.user_id = p_caller
      and m.role = 'admin'
      and m.active
  );
$$;

create or replace function public.add_org_member(
  p_org uuid, p_user_id uuid, p_username text,
  p_display_name text, p_role text, p_caller uuid
) returns jsonb
language plpgsql security invoker as $$
declare
  v_row record;
begin
  if p_role not in ('admin','supervisor','crew') then
    return jsonb_build_object('ok', false, 'error', 'bad_role');
  end if;
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;

  select * into v_row from public.org_members
  where org_id = p_org and user_id = p_user_id;
  if found then
    return jsonb_build_object('ok', false, 'error', 'user_already_a_member');
  end if;

  begin
    insert into public.org_members (
      org_id, user_id, username, display_name, role, active
    ) values (p_org, p_user_id, p_username, p_display_name, p_role, true)
    returning * into v_row;
    return jsonb_build_object('ok', true, 'member_id', v_row.id);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'username_taken');
  end;
end;
$$;

create or replace function public.set_org_member_role(
  p_org uuid, p_target uuid, p_new_role text, p_caller uuid
) returns jsonb
language plpgsql security invoker as $$
declare
  v_target record;
begin
  if p_new_role not in ('admin','supervisor','crew') then
    return jsonb_build_object('ok', false, 'error', 'bad_role');
  end if;
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if p_target = p_caller and p_new_role <> 'admin' then
    return jsonb_build_object('ok', false, 'error', 'cannot_demote_self');
  end if;

  select * into v_target from public.org_members
  where org_id = p_org and user_id = p_target
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'member_not_found');
  end if;

  if v_target.role = 'admin' and v_target.active and p_new_role <> 'admin' then
    if public.active_admin_count(p_org) <= 1 then
      return jsonb_build_object('ok', false, 'error', 'last_admin_lockout');
    end if;
  end if;

  update public.org_members set role = p_new_role
  where org_id = p_org and user_id = p_target;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.set_org_member_active(
  p_org uuid, p_target uuid, p_active boolean, p_caller uuid
) returns jsonb
language plpgsql security invoker as $$
declare
  v_target record;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;

  select * into v_target from public.org_members
  where org_id = p_org and user_id = p_target
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'member_not_found');
  end if;

  if p_active = false and v_target.active and v_target.role = 'admin' then
    if v_target.user_id = p_caller then
      return jsonb_build_object('ok', false, 'error', 'cannot_deactivate_self');
    end if;
    if public.active_admin_count(p_org) <= 1 then
      return jsonb_build_object('ok', false, 'error', 'last_admin_lockout');
    end if;
  end if;

  update public.org_members set active = p_active
  where org_id = p_org and user_id = p_target;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.set_org_member_password(
  p_org uuid, p_target uuid, p_new_password text, p_caller uuid
) returns jsonb
language plpgsql security invoker as $$
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if length(p_new_password) < 8 then
    return jsonb_build_object('ok', false, 'error', 'password_too_short');
  end if;
  if not exists (
    select 1 from public.org_members where org_id = p_org and user_id = p_target
  ) then
    return jsonb_build_object('ok', false, 'error', 'member_not_found');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
