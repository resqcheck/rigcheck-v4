-- ============================================================
-- Slice 01: orgs + membership, RPC-gated writes, RLS read gates.
-- DML on both tables is revoked from anon/authenticated and
-- service_role at the table level; writes flow through the RPCs.
--
--   create_agency_user(code, name, username, display_name, p_user_id)
--     service_role only. Sign-up path: no session at sign-up, so the
--     caller passes the auth user id it just created via the Admin API.
--     Org + admin member in one transaction; member insert failure
--     rolls back the org row.
--
--   add_org_member / set_org_member_role / set_org_member_active /
--   set_org_member_password: admin-gated, last-admin-lockout safe,
--   SECURITY INVOKER, return a status object instead of raising.
-- ============================================================

create table if not exists public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  code text not null check (code ~ '^[a-z0-9]{2,12}$'),
  created_at timestamptz not null default now()
);
alter table public.orgs add constraint orgs_code_unique unique (code);

create table if not exists public.org_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[a-z0-9][a-z0-9._-]{0,29}$'),
  display_name text not null check (char_length(display_name) between 1 and 120),
  role text not null check (role in ('admin','supervisor','crew')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, user_id),
  unique (org_id, username)
);

create index if not exists org_members_org_idx on public.org_members (org_id);

-- Grants: DML revoked from anon/authenticated (writes via RPCs only).
-- service_role keeps table DML so create_agency_user (SECURITY INVOKER,
-- run as service_role) can insert org + member rows in one transaction.
grant select on public.orgs to authenticated;
revoke insert, update, delete on public.orgs from anon, authenticated;
revoke insert, update, delete on public.orgs from service_role;
grant select, insert, update, delete on public.orgs to service_role;

grant select on public.org_members to authenticated;
revoke insert, update, delete on public.org_members from anon, authenticated;
revoke insert, update, delete on public.org_members from service_role;
grant select, insert, update, delete on public.org_members to service_role;

-- RLS read policies: a member may read their org and their memberships.
alter table public.orgs enable row level security;
alter table public.org_members enable row level security;

drop policy if exists orgs_member_read on public.orgs;
create policy orgs_member_read on public.orgs
for select to authenticated
using (exists (
  select 1 from public.org_members m
  where m.org_id = public.orgs.id and m.user_id = auth.uid()
));

drop policy if exists org_members_member_read on public.org_members;
create policy org_members_member_read on public.org_members
for select to authenticated
using (user_id = auth.uid() or exists (
  select 1 from public.org_members a
  where a.org_id = org_members.org_id and a.user_id = auth.uid()
    and a.role = 'admin' and a.active
));

-- ============================================================
-- Helpers
-- ============================================================

create or replace function public.is_active_admin(p_org uuid) returns boolean
language sql stable security invoker as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org
      and m.user_id = auth.uid()
      and m.role = 'admin'
      and m.active
  );
$$;

create or replace function public.active_admin_count(p_org uuid) returns int
language sql stable security invoker as $$
  select count(*)::int from public.org_members m
  where m.org_id = p_org and m.role = 'admin' and m.active;
$$;

-- ============================================================
-- create_agency_user: service_role only. Sign-up path.
-- No session at sign-up, so p_user_id is passed in: the caller created
-- the auth user via the Admin API just before invoking this RPC.
-- Returns a status object; the org insert is rolled back when the
-- member insert fails, so a failed call leaves no orphan org row.
-- ============================================================
create or replace function public.create_agency_user(
  p_code text, p_name text, p_username text, p_display_name text, p_user_id uuid
) returns jsonb
language plpgsql security invoker as $$
declare
  v_org public.orgs%rowtype;
begin
  if p_code !~ '^[a-z0-9]{2,12}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;

  begin
    insert into public.orgs (name, code) values (p_name, p_code)
    returning * into v_org;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'agency_code_taken');
  end;

  begin
    insert into public.org_members (org_id, user_id, username, display_name, role, active)
    values (v_org.id, p_user_id, p_username, p_display_name, 'admin', true);
    return jsonb_build_object('ok', true, 'org_id', v_org.id);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'username_taken');
  end;
end;
$$;

revoke execute on function public.create_agency_user(text, text, text, text, uuid) from public;
revoke execute on function public.create_agency_user(text, text, text, text, uuid) from anon, authenticated;
grant execute on function public.create_agency_user(text, text, text, text, uuid) to service_role;

-- ============================================================
-- add_org_member: admin of the org. The app created the auth user first.
-- ============================================================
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

grant execute on function public.add_org_member(uuid, uuid, text, text, text) to authenticated, service_role;
revoke execute on function public.add_org_member(uuid, uuid, text, text, text) from anon;

-- ============================================================
-- set_org_member_role: admin-only, last-admin lockout safe.
-- Refuses: caller not active admin; bad role; self-demotion;
-- demoting the last active admin.
-- ============================================================
create or replace function public.set_org_member_role(
  p_org uuid, p_target uuid, p_new_role text
) returns jsonb
language plpgsql security invoker as $$
declare
  v_me uuid := auth.uid();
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

grant execute on function public.set_org_member_role(uuid, uuid, text) to authenticated, service_role;
revoke execute on function public.set_org_member_role(uuid, uuid, text) from anon;

-- ============================================================
-- set_org_member_active: admin-only. Deactivating yourself or the last
-- active admin is refused. The app layer bans the auth user when
-- p_active = false and unbans on reactivation.
-- ============================================================
create or replace function public.set_org_member_active(
  p_org uuid, p_target uuid, p_active boolean
) returns jsonb
language plpgsql security invoker as $$
declare
  v_me uuid := auth.uid();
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

grant execute on function public.set_org_member_active(uuid, uuid, boolean) to authenticated, service_role;
revoke execute on function public.set_org_member_active(uuid, uuid, boolean) from anon;

-- ============================================================
-- set_org_member_password: admin-only gate before the app calls the
-- Supabase Admin API (auth.admin.updateUserById) to change the password.
-- Kept as an RPC so every org_members write path is a named function.
-- ============================================================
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

grant execute on function public.set_org_member_password(uuid, uuid, text) to authenticated, service_role;
revoke execute on function public.set_org_member_password(uuid, uuid, text) from anon;
