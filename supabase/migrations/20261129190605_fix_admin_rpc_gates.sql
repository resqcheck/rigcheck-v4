-- ============================================================
-- The admin-gated RPCs must work when the app calls them with the
-- service-role client carrying the *user's* JWT (not the caller's
-- own session). auth.uid() returns NULL for the service_role role,
-- so the admin gate silently fails and every user action bounces.
--
-- Fix: the app layer sets request.jwt.claim.sub to the acting admin's
-- user id (from the sb-access-token cookie) on every user action.
-- The RPCs read that claim instead of auth.uid().
--
-- Supabase PostgREST sets request.jwt.claim.sub from the JWT; for a
-- service_role request the claim is the service role's own sub unless
-- the app overrode it via set_config on the session.
-- ============================================================

create or replace function public.is_active_admin(p_org uuid) returns boolean
language sql stable security invoker as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org
      and m.user_id = coalesce(
        current_setting('request.jwt.claim.sub', true)::uuid,
        auth.uid()
      )
      and m.role = 'admin'
      and m.active
  );
$$;

create or replace function public.set_org_member_role(
  p_org uuid, p_target uuid, p_new_role text
) returns jsonb
language plpgsql security invoker as $$
declare
  v_me uuid := coalesce(current_setting('request.jwt.claim.sub', true)::uuid, auth.uid());
  v_target record;
begin
  if p_new_role not in ('admin','supervisor','crew') then
    return jsonb_build_object('ok', false, 'error', 'bad_role');
  end if;
  if not public.is_active_admin(p_org) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  if p_target = v_me and p_new_role <> 'admin' then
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
  p_org uuid, p_target uuid, p_active boolean
) returns jsonb
language plpgsql security invoker as $$
declare
  v_me uuid := coalesce(current_setting('request.jwt.claim.sub', true)::uuid, auth.uid());
  v_target record;
begin
  if not public.is_active_admin(p_org) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;

  select * into v_target from public.org_members
  where org_id = p_org and user_id = p_target
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'member_not_found');
  end if;

  if p_active = false and v_target.active and v_target.role = 'admin' then
    if v_target.user_id = v_me then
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
  p_org uuid, p_target uuid, p_new_password text
) returns jsonb
language plpgsql security invoker as $$
begin
  if not public.is_active_admin(p_org) then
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

-- add_org_member: same admin gate; the app sets the claim to the admin.
create or replace function public.add_org_member(
  p_org uuid, p_user_id uuid, p_username text,
  p_display_name text, p_role text
) returns jsonb
language plpgsql security invoker as $$
declare
  v_row record;
begin
  if p_role not in ('admin','supervisor','crew') then
    return jsonb_build_object('ok', false, 'error', 'bad_role');
  end if;
  if not public.is_active_admin(p_org) then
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
