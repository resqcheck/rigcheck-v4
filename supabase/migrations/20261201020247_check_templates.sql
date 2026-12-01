-- ============================================================
-- Slice 06 (migration 1): check templates — the check BUILDER.
--
-- Step 6 of the spec build order only: templates that describe
-- a vehicle check. No running checks, no scheduling, no
-- write-back (those are step 7).
--
--   check_templates: one template per name in the org. A
--   template targets one location (a vehicle, a repository, or
--   a sublocation of one) and is assigned to a role ('crew' or
--   'supervisor'). category_filter is the partial-check scope:
--   when set, the template covers only items in that category
--   inside the target location (spec: "only IV and medication
--   administration supplies in Main repository").
--
--   check_template_fields: the crew & shift fields an admin
--   defines (spec: crew, physical truck, odometer, pagers and
--   radios, keys, gas meters). field_type is 'text', 'number',
--   'yes_no' or 'pick_list'; pick_list options are stored
--   newline-separated in options.
--
--   check_template_sections: a section of the check, ordered.
--   A section links to a sublocation of the target location
--   (sublocation_id) or, for a partial check, to an item
--   category scope inside the target (category_scope). Exactly
--   one of the two is set per section.
--
--   check_template_lines: the lines inside a section, one row
--   per line. line_type is one of:
--     'present'         present checkbox (e.g. backboard)
--     'slot'            either-or pick, linked to a slot
--     'number'          number with amber/red thresholds
--     'seal'            seal entry, linked to a sealable
--                       sublocation
--     'verify_contents' verify contents (used after a broken
--                       seal)
--   Type-specific columns are nullable; a CHECK constraint
--   ties each type to its columns.
--
-- Reads: RLS — every member of the org reads all four tables
-- (is_org_member, same pattern as stock and location_seals).
-- Writes: DML revoked from anon, authenticated AND service_role
-- at the GRANT level; all writes flow through the admin-gated
-- RPCs below, which return a status object instead of raising.
--
-- The crew & shift section is implicit (it is the set of
-- check_template_fields); there is no row for it in
-- check_template_sections. Sections number the sublocation
-- sections of the check.
-- ============================================================

create table if not exists public.check_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  target_location_id uuid not null references public.locations(id) on delete cascade,
  assigned_role text not null check (assigned_role in ('crew', 'supervisor')),
  category_filter text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name),
  constraint check_templates_category_not_both check (
    category_filter is null or assigned_role in ('crew', 'supervisor')
  )
);

create index if not exists check_templates_org_idx on public.check_templates (org_id);

grant select on public.check_templates to authenticated;
revoke insert, update, delete on public.check_templates from anon, authenticated;
revoke insert, update, delete on public.check_templates from service_role;

alter table public.check_templates enable row level security;
alter table public.check_templates force row level security;
drop policy if exists check_templates_member_read on public.check_templates;
create policy check_templates_member_read on public.check_templates
  for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists check_templates_admin_write on public.check_templates;
create policy check_templates_admin_write on public.check_templates
  for all to authenticated
  using (public.is_active_admin(org_id, auth.uid()))
  with check (public.is_active_admin(org_id, auth.uid()));
revoke select on public.check_templates from anon;

-- ============================================================
-- check_template_fields: crew & shift fields, ordered.
-- ============================================================
create table if not exists public.check_template_fields (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  template_id uuid not null references public.check_templates(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 120),
  field_type text not null check (field_type in ('text', 'number', 'yes_no', 'pick_list')),
  options text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  constraint check_template_fields_pick_list_needs_options check (
    field_type <> 'pick_list' or (options is not null and char_length(trim(options)) >= 1)
  )
);

create index if not exists check_template_fields_org_idx on public.check_template_fields (org_id);
create index if not exists check_template_fields_template_idx on public.check_template_fields (template_id, sort_order);

grant select on public.check_template_fields to authenticated;
revoke insert, update, delete on public.check_template_fields from anon, authenticated;
revoke insert, update, delete on public.check_template_fields from service_role;

alter table public.check_template_fields enable row level security;
alter table public.check_template_fields force row level security;
drop policy if exists check_template_fields_member_read on public.check_template_fields;
create policy check_template_fields_member_read on public.check_template_fields
  for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists check_template_fields_admin_write on public.check_template_fields;
create policy check_template_fields_admin_write on public.check_template_fields
  for all to authenticated
  using (public.is_active_admin(org_id, auth.uid()))
  with check (public.is_active_admin(org_id, auth.uid()));
revoke select on public.check_template_fields from anon;

-- ============================================================
-- check_template_sections: sublocation sections of a template.
-- Exactly one of sublocation_id / category_scope is set.
-- ============================================================
create table if not exists public.check_template_sections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  template_id uuid not null references public.check_templates(id) on delete cascade,
  sublocation_id uuid references public.locations(id) on delete cascade,
  category_scope text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  constraint check_template_sections_exactly_one_scope check (
    (sublocation_id is not null and category_scope is null)
    or (sublocation_id is null and category_scope is not null and char_length(trim(category_scope)) >= 1)
  )
);

create index if not exists check_template_sections_org_idx on public.check_template_sections (org_id);
create index if not exists check_template_sections_template_idx on public.check_template_sections (template_id, sort_order);

grant select on public.check_template_sections to authenticated;
revoke insert, update, delete on public.check_template_sections from anon, authenticated;
revoke insert, update, delete on public.check_template_sections from service_role;

alter table public.check_template_sections enable row level security;
alter table public.check_template_sections force row level security;
drop policy if exists check_template_sections_member_read on public.check_template_sections;
create policy check_template_sections_member_read on public.check_template_sections
  for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists check_template_sections_admin_write on public.check_template_sections;
create policy check_template_sections_admin_write on public.check_template_sections
  for all to authenticated
  using (public.is_active_admin(org_id, auth.uid()))
  with check (public.is_active_admin(org_id, auth.uid()));
revoke select on public.check_template_sections from anon;

-- ============================================================
-- check_template_lines: the lines inside a section. Type-
-- specific columns are nullable; the CHECK constraint ties
-- each line_type to its own columns.
-- ============================================================
create table if not exists public.check_template_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  template_id uuid not null references public.check_templates(id) on delete cascade,
  section_id uuid not null references public.check_template_sections(id) on delete cascade,
  line_type text not null check (line_type in (
    'present', 'slot', 'number', 'seal', 'verify_contents'
  )),
  label text not null check (char_length(label) between 1 and 120),
  sort_order int not null default 0,
  amber_below numeric,
  red_below numeric,
  slot_id uuid references public.location_slots(id) on delete cascade,
  sealable_location_id uuid,
  created_at timestamptz not null default now(),
  constraint check_template_lines_number_thresholds check (
    line_type <> 'number'
    or (amber_below is not null and red_below is not null and amber_below > red_below)
  ),
  constraint check_template_lines_slot_needs_slot check (
    line_type <> 'slot' or slot_id is not null
  ),
  constraint check_template_lines_seal_needs_location check (
    line_type <> 'seal' or sealable_location_id is not null
  ),
  constraint check_template_lines_one_ref check (
    coalesce((slot_id is not null)::int + (sealable_location_id is not null)::int, 0) <= 1
  )
);

create index if not exists check_template_lines_org_idx on public.check_template_lines (org_id);
create index if not exists check_template_lines_template_idx on public.check_template_lines (template_id, section_id, sort_order);

grant select on public.check_template_lines to authenticated;
revoke insert, update, delete on public.check_template_lines from anon, authenticated;
revoke insert, update, delete on public.check_template_lines from service_role;

alter table public.check_template_lines enable row level security;
alter table public.check_template_lines force row level security;
drop policy if exists check_template_lines_member_read on public.check_template_lines;
create policy check_template_lines_member_read on public.check_template_lines
  for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists check_template_lines_admin_write on public.check_template_lines;
create policy check_template_lines_admin_write on public.check_template_lines
  for all to authenticated
  using (public.is_active_admin(org_id, auth.uid()))
  with check (public.is_active_admin(org_id, auth.uid()));
revoke select on public.check_template_lines from anon;

-- ============================================================
-- Template write RPCs. The app calls them with the service-role
-- client and passes p_caller = the acting admin's user id. The
-- admin gate (is_active_admin) still enforces admin-only; each
-- returns a status object instead of raising.
-- ============================================================

-- create_check_template: admin of the org. The target location
-- must exist in the org; assigned_role must be 'crew' or
-- 'supervisor'. category_filter is optional (partial check).
-- The name must be unique in the org.
create or replace function public.create_check_template(
  p_org uuid, p_name text, p_target_location uuid,
  p_assigned_role text, p_category_filter text, p_caller uuid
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
  if char_length(trim(coalesce(p_name, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  if p_assigned_role not in ('crew', 'supervisor') then
    return jsonb_build_object('ok', false, 'error', 'bad_role');
  end if;
  if not exists (
    select 1 from public.locations where id = p_target_location and org_id = p_org
  ) then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;

  begin
    insert into public.check_templates (
      org_id, name, target_location_id, assigned_role, category_filter
    ) values (
      p_org, trim(p_name), p_target_location, p_assigned_role,
      case when trim(coalesce(p_category_filter, '')) = '' then null else trim(p_category_filter) end
    )
    returning id into v_id;
    return jsonb_build_object('ok', true, 'template_id', v_id);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'duplicate_name');
  end;
end;
$$;

grant execute on function public.create_check_template(uuid, text, uuid, text, text, uuid) to authenticated, service_role;
revoke execute on function public.create_check_template(uuid, text, uuid, text, text, uuid) from anon;

-- update_check_template: admin of the org. Renames the template
-- and/or changes its target location, assigned role and
-- category filter. Every field is re-validated; nothing moves
-- when validation fails.
create or replace function public.update_check_template(
  p_org uuid, p_template uuid, p_name text,
  p_target_location uuid, p_assigned_role text,
  p_category_filter text, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.check_templates%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  select * into v_row from public.check_templates
  where id = p_template and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'template_not_found');
  end if;
  if char_length(trim(coalesce(p_name, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  if p_assigned_role not in ('crew', 'supervisor') then
    return jsonb_build_object('ok', false, 'error', 'bad_role');
  end if;
  if not exists (
    select 1 from public.locations where id = p_target_location and org_id = p_org
  ) then
    return jsonb_build_object('ok', false, 'error', 'location_not_found');
  end if;

  begin
    update public.check_templates set
      name = trim(p_name),
      target_location_id = p_target_location,
      assigned_role = p_assigned_role,
      category_filter = case when trim(coalesce(p_category_filter, '')) = '' then null else trim(p_category_filter) end,
      updated_at = now()
    where id = p_template and org_id = p_org;
    return jsonb_build_object('ok', true);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'duplicate_name');
  end;
end;
$$;

grant execute on function public.update_check_template(uuid, uuid, text, uuid, text, text, uuid) to authenticated, service_role;
revoke execute on function public.update_check_template(uuid, uuid, text, uuid, text, text, uuid) from anon;

-- delete_check_template: admin of the org. Fields, sections and
-- lines cascade with the template.
create or replace function public.delete_check_template(
  p_org uuid, p_template uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.check_templates%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  select * into v_row from public.check_templates
  where id = p_template and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'template_not_found');
  end if;

  delete from public.check_templates where id = p_template and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.delete_check_template(uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.delete_check_template(uuid, uuid, uuid) from anon;

-- add_template_field: admin of the org. Adds a crew & shift
-- field to the template. The template must belong to the org;
-- pick_list fields need at least one option.
create or replace function public.add_template_field(
  p_org uuid, p_template uuid, p_label text,
  p_field_type text, p_options text, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.check_templates%rowtype;
  v_id uuid;
  v_sort int;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  select * into v_row from public.check_templates
  where id = p_template and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'template_not_found');
  end if;
  if char_length(trim(coalesce(p_label, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_label');
  end if;
  if p_field_type not in ('text', 'number', 'yes_no', 'pick_list') then
    return jsonb_build_object('ok', false, 'error', 'bad_field_type');
  end if;
  if p_field_type = 'pick_list' and char_length(trim(coalesce(p_options, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'no_options');
  end if;

  select coalesce(max(sort_order), 0) + 1 into v_sort
  from public.check_template_fields
  where template_id = p_template;

  insert into public.check_template_fields (
    org_id, template_id, label, field_type, options, sort_order
  ) values (
    p_org, p_template, trim(p_label), p_field_type,
    case when p_field_type = 'pick_list' then replace(trim(p_options), chr(10), ', ') end,
    v_sort
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'field_id', v_id);
end;
$$;

grant execute on function public.add_template_field(uuid, uuid, text, text, text, uuid) to authenticated, service_role;
revoke execute on function public.add_template_field(uuid, uuid, text, text, text, uuid) from anon;

-- delete_template_field: admin of the org. The field must
-- belong to the org's template.
create or replace function public.delete_template_field(
  p_org uuid, p_field uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.check_template_fields%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  select * into v_row from public.check_template_fields
  where id = p_field and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'field_not_found');
  end if;

  delete from public.check_template_fields where id = p_field and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.delete_template_field(uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.delete_template_field(uuid, uuid, uuid) from anon;

-- add_template_section: admin of the org. Adds a section to the
-- template, linking it to either a sublocation of the target
-- (sublocation) or an item-category scope inside the target
-- (category_scope, for partial checks). Exactly one of the two
-- is supplied. A sublocation section must exist in the org AND
-- must live inside the template's target location (direct child
-- or deeper descendant), so the builder can never point at a
-- sublocation of some other location.
create or replace function public.add_template_section(
  p_org uuid, p_template uuid, p_sublocation uuid,
  p_category_scope text, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.check_templates%rowtype;
  v_sort int;
  v_id uuid;
  v_inside boolean;
  v_walk uuid;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  select * into v_row from public.check_templates
  where id = p_template and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'template_not_found');
  end if;

  if p_sublocation is not null and coalesce(trim(p_category_scope), '') <> '' then
    return jsonb_build_object('ok', false, 'error', 'ambiguous_scope');
  end if;
  if p_sublocation is null and char_length(trim(coalesce(p_category_scope, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'missing_scope');
  end if;

  if p_sublocation is not null then
    if not exists (
      select 1 from public.locations where id = p_sublocation and org_id = p_org
    ) then
      return jsonb_build_object('ok', false, 'error', 'location_not_found');
    end if;
    -- Walk up from the sublocation; the target must be in the
    -- chain above it (the sublocation itself is a sublocation of
    -- the target, not the target itself).
    v_inside := false;
    v_walk := p_sublocation;
    loop
      select parent_id into v_walk from public.locations
      where id = v_walk and org_id = p_org;
      exit when not found;
      if v_walk = v_row.target_location_id then
        v_inside := true;
        exit;
      end if;
      if v_walk is null then
        exit;
      end if;
    end loop;
    if not v_inside then
      return jsonb_build_object('ok', false, 'error', 'not_in_target');
    end if;
  end if;

  select coalesce(max(sort_order), 0) + 1 into v_sort
  from public.check_template_sections
  where template_id = p_template;

  insert into public.check_template_sections (
    org_id, template_id, sublocation_id, category_scope, sort_order
  ) values (
    p_org, p_template,
    case when p_sublocation is not null then p_sublocation else null end,
    case when p_sublocation is null then trim(p_category_scope) else null end,
    v_sort
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'section_id', v_id);
end;
$$;

grant execute on function public.add_template_section(uuid, uuid, uuid, text, uuid) to authenticated, service_role;
revoke execute on function public.add_template_section(uuid, uuid, uuid, text, uuid) from anon;

-- delete_template_section: admin of the org. The section's lines
-- cascade with it.
create or replace function public.delete_template_section(
  p_org uuid, p_section uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.check_template_sections%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  select * into v_row from public.check_template_sections
  where id = p_section and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'section_not_found');
  end if;

  delete from public.check_template_sections where id = p_section and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.delete_template_section(uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.delete_template_section(uuid, uuid, uuid) from anon;

-- add_template_line: admin of the org. Adds one line to a
-- section of the template. The line type carries its own
-- references:
--   'present'         no extra columns
--   'slot'            p_slot must be a slot of the org
--   'number'          p_amber_below and p_red_below are required,
--                     amber_below > red_below (e.g. O2 1250 / 1000)
--   'seal'            p_sealable_location must exist, belong to
--                     the org and be sealable
--   'verify_contents' no extra columns (used after a broken seal)
create or replace function public.add_template_line(
  p_org uuid, p_template uuid, p_section uuid, p_line_type text,
  p_label text, p_amber_below numeric, p_red_below numeric,
  p_slot uuid, p_sealable_location uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_tpl public.check_templates%rowtype;
  v_sec public.check_template_sections%rowtype;
  v_sort int;
  v_id uuid;
  v_loc public.locations%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;

  select * into v_tpl from public.check_templates
  where id = p_template and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'template_not_found');
  end if;
  select * into v_sec from public.check_template_sections
  where id = p_section and org_id = p_org and template_id = p_template
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'section_not_found');
  end if;

  if char_length(trim(coalesce(p_label, ''))) < 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_label');
  end if;
  if p_line_type not in ('present', 'slot', 'number', 'seal', 'verify_contents') then
    return jsonb_build_object('ok', false, 'error', 'bad_line_type');
  end if;

  if p_line_type = 'slot' then
    if not exists (
      select 1 from public.location_slots where id = p_slot and org_id = p_org
    ) then
      return jsonb_build_object('ok', false, 'error', 'slot_not_found');
    end if;
  end if;

  if p_line_type = 'number' then
    if p_amber_below is null or p_red_below is null then
      return jsonb_build_object('ok', false, 'error', 'thresholds_required');
    end if;
    if not (p_amber_below > p_red_below) then
      return jsonb_build_object('ok', false, 'error', 'bad_thresholds');
    end if;
  end if;

  if p_line_type = 'seal' then
    if p_sealable_location is null then
      return jsonb_build_object('ok', false, 'error', 'seal_location_required');
    end if;
    select * into v_loc from public.locations
    where id = p_sealable_location and org_id = p_org;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'location_not_found');
    end if;
    if not v_loc.sealable then
      return jsonb_build_object('ok', false, 'error', 'not_sealable');
    end if;
  end if;

  select coalesce(max(sort_order), 0) + 1 into v_sort
  from public.check_template_lines
  where section_id = p_section;

  insert into public.check_template_lines (
    org_id, template_id, section_id, line_type, label, sort_order,
    amber_below, red_below, slot_id, sealable_location_id
  ) values (
    p_org, p_template, p_section, p_line_type, trim(p_label), v_sort,
    case when p_line_type = 'number' then p_amber_below else null end,
    case when p_line_type = 'number' then p_red_below else null end,
    case when p_line_type = 'slot' then p_slot else null end,
    case when p_line_type = 'seal' then p_sealable_location else null end
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'line_id', v_id);
end;
$$;

grant execute on function public.add_template_line(uuid, uuid, uuid, text, text, numeric, numeric, uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.add_template_line(uuid, uuid, uuid, text, text, numeric, numeric, uuid, uuid, uuid) from anon;

-- delete_template_line: admin of the org.
create or replace function public.delete_template_line(
  p_org uuid, p_line uuid, p_caller uuid
) returns jsonb
language plpgsql security definer
set search_path to public, auth
as $$
declare
  v_row public.check_template_lines%rowtype;
begin
  if p_caller is null or not public.is_active_admin(p_org, p_caller) then
    return jsonb_build_object('ok', false, 'error', 'not_an_active_admin');
  end if;
  select * into v_row from public.check_template_lines
  where id = p_line and org_id = p_org
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'line_not_found');
  end if;

  delete from public.check_template_lines where id = p_line and org_id = p_org;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.delete_template_line(uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.delete_template_line(uuid, uuid, uuid) from anon;

-- ============================================================
-- suggest_section_lines: read-only pre-fill helper. For a
-- sublocation section it returns jsonb arrays built from what is
-- already in that sublocation:
--   placeholders: one 'present' line per placeholder item
--     ("supposed to be here: 4 NRB" -> label = item name,
--     expected quantity attached)
--   slots: one 'slot' line per either-or slot (scoop or Reeves)
--   seals: one 'seal' line per direct child location that is
--     sealable (a 'verify_contents' line is suggested alongside
--     it so the admin knows both exist after a broken seal)
-- A category-scope section (partial check) has empty arrays.
-- Every array is built from a plain subquery so an empty
-- sublocation returns [] instead of an error. Every member of
-- the org can call it; it never writes.
-- ============================================================

create or replace function public.suggest_section_lines(
  p_org uuid, p_template uuid, p_section uuid
) returns jsonb
language plpgsql stable
set search_path to public, auth
as $$
declare
  v_sec public.check_template_sections%rowtype;
  v_ph jsonb;
  v_slots jsonb;
  v_seals jsonb;
begin
  select * into v_sec from public.check_template_sections
  where id = p_section and org_id = p_org;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'section_not_found');
  end if;

  if v_sec.sublocation_id is null then
    return jsonb_build_object(
      'ok', true,
      'placeholders', '[]'::jsonb,
      'slots', '[]'::jsonb,
      'seals', '[]'::jsonb
    );
  end if;

  select coalesce(jsonb_agg(obj), '[]'::jsonb) into v_ph
  from (
    select jsonb_build_object(
      'label', i.name || ' (' || ph.expected_quantity || ' expected)',
      'item_id', i.id,
      'item_name', i.name,
      'expected_quantity', ph.expected_quantity
    ) as obj
    from public.location_placeholders ph
    join public.items i on i.id = ph.item_id and i.org_id = p_org
    where ph.location_id = v_sec.sublocation_id and ph.org_id = p_org
    order by i.name
  ) t;

  select coalesce(jsonb_agg(obj), '[]'::jsonb) into v_slots
  from (
    select jsonb_build_object(
      'label', s.expected_quantity || ' in slot',
      'slot_id', s.id,
      'expected_quantity', s.expected_quantity,
      'allowed_items', (
        select coalesce(jsonb_agg(x.name), '[]'::jsonb)
        from public.slot_allowed_items sa
        join public.items x on x.id = sa.item_id and x.org_id = p_org
        where sa.slot_id = s.id
      ),
      'current_item', ci.name
    ) as obj
    from public.location_slots s
    left join public.items ci on ci.id = s.current_item
    where s.location_id = v_sec.sublocation_id and s.org_id = p_org
    order by s.created_at, s.id
  ) t;

  select coalesce(jsonb_agg(obj), '[]'::jsonb) into v_seals
  from (
    select jsonb_build_object(
      'label', c.name,
      'location_id', c.id,
      'sealable', c.sealable
    ) as obj
    from public.locations c
    where c.parent_id = v_sec.sublocation_id and c.org_id = p_org
      and c.sealable
    order by c.sort_order, c.name
  ) t;

  return jsonb_build_object(
    'ok', true,
    'placeholders', v_ph,
    'slots', v_slots,
    'seals', v_seals
  );
end;
$$;

grant execute on function public.suggest_section_lines(uuid, uuid, uuid) to authenticated, service_role;
revoke execute on function public.suggest_section_lines(uuid, uuid, uuid) from anon;
