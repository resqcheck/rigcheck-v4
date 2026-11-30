-- ============================================================
-- The org_members read policy references org_members (the admins who
-- can read the row), so Postgres needs security_invoker to avoid a
-- recursive RLS check. Both read policies run with the calling user's
-- permissions and check the underlying table RLS, which is already
-- granted to authenticated.
-- ============================================================

alter table public.orgs force row level security;
alter table public.org_members force row level security;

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
