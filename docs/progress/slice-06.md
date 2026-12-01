# Slice 06 — check builder

## Scope
Step 6 of the spec build order: the check BUILDER only. No running
checks, no scheduling, no write-back.

- Templates: name ("Ambulance 1A daily"), target location (a
  vehicle, a repository, or a sublocation of one), assigned role
  (crew or supervisor).
- Crew & shift section: admin defines its fields (text, number,
  yes/no, pick-list). Examples: crew, physical truck, odometer,
  pagers and radios, keys, gas meters.
- Sections: admin picks a section from a dropdown of the target
  location's existing sublocations; each section links to that
  sublocation.
- Lines inside a section, by type:
  - present checkbox (e.g. backboard)
  - either-or pick, linked to a slot (e.g. scoop or Reeves)
  - number with thresholds: amber below X, red below Y (O2 1250/1000)
  - seal entry, linked to a sealable sublocation
  - verify contents (used after a broken seal)
  When a section is added, suggested lines are pre-filled from what
  is already in that sublocation (placeholder items, slots,
  sealable children); the admin can edit or remove them.
- Partial checks: a template can target part of a location by
  picking specific sublocations or item categories (e.g. only IV
  and medication administration supplies in Main repository).
- Templates are viewable by everyone in the org; editable by admins
  only. Writes go through RPCs that return status objects; RLS by
  org.

## Design notes
- check_templates: id, org_id, name, target_location_id,
  assigned_role ('crew'|'supervisor'), category_filter (nullable —
  partial check by item category), created_at, updated_at.
  Unique (org_id, name).
- check_template_sections: ordered section of a template. Links to
  either a sublocation (sublocation_id) or an item category scope
  (category_scope), one or the other; the section is numbered in
  order.
- check_template_fields: the crew & shift fields, in order.
  field_type: 'text'|'number'|'yes_no'|'pick_list'; label; options
  (pick-list values, newline separated).
- check_template_lines: one row per line under a section. line_type:
  'present'|'slot'|'number'|'seal'|'verify_contents'; label;
  slot lines carry slot_id (location_slots); number lines carry
  amber_below + red_below numeric thresholds; seal lines carry
  sealable_location_id (must be sealable). Pre-filled suggestions
  are not stored — they are generated at creation from the
  sublocation's live placeholders, slots and sealable children, and
  the admin saves them as normal lines.
- All tables org-scoped with membership RLS read; writes admin-only
  via RPCs returning status objects; DML revoked from anon,
  authenticated and service_role at the GRANT level.
- RPCs (admin-gated, p_caller pattern, status objects):
  - create_check_template(org, name, target_location, assigned_role,
    category_filter, caller) -> template_id
  - update_check_template (rename / target / role / category)
  - delete_check_template
  - add_template_field(template, label, field_type, options, caller)
  - delete_template_field
  - add_template_section(template, sublocation_id, category_scope,
    caller) -> section_id
  - delete_template_section (cascades its lines)
  - add_template_line(template, section, line_type, label,
    amber_below, red_below, slot_id, sealable_location_id, caller)
  - delete_template_line
  - suggest_section_lines(template, section, caller): read-only
    helper returning jsonb of suggested lines from the
    sublocation's placeholders, slots and sealable children.
- UI: new /checks page. Read gate: every active member sees the
  template list and a read-only detail view. Write gate: admins
  only; edit forms on the same page. Home page gets a Checks link.

## Checklist
- [x] Progress file + commit
- [x] Migration: check_templates + check_template_sections +
      check_template_fields + check_template_lines, RLS + grants,
      all RPCs with status objects; apply with ON_ERROR_STOP
- [x] Smoke-test every new RPC as app role (SET LOCAL ROLE
      authenticated + jwt claim); RLS read as a plain member
- [x] rpc.ts: check template wrappers + rpc.spec.ts tests
- [x] actions/checks.ts wrappers + spec test
- [x] /checks page: member read gate, admin write gate; template
      list + create/rename/delete
      list + create/rename/delete
- [x] /checks editor: crew & shift fields, sections from
      sublocation dropdown with pre-filled suggested lines, all
      five line types, partial checks via category filter
      sublocation dropdown with pre-filled suggested lines, all
      five line types, partial checks via category filter
- [x] Home page: Checks link
- [x] Playwright e2e tests: build a full template end to end,
      partial check with category filter, pre-fill on section add,
      member can view but not edit, RLS denial silent
- [x] docs/decisions.md + docs/lessons.md appends; manual browser
      steps; stop for Tom's check
- [x] Commit gate: svelte-check 0 errors, full vitest, full
      Playwright
- [x] Commit + push branch slice-06-check-builder

## Manual browser test steps
1. Sign in as an admin (any existing admin org). Go to /home and
   click the Checks link.
2. On /checks, create a template: name "Ambulance 1A daily",
   assigned role Crew, target location = your vehicle location.
   The template card appears under Templates with "targets <vehicle>".
3. In the card, add crew & shift fields: "Crew" (text), "Odometer"
   (number), "Gas meter" (pick-list with options OK / LOW, one per
   line). Each field appears in the Crew & shift fields list.
4. Add two sections: pick two sublocations of the target location
   from the section dropdown (or type a category scope). Each section
   card appears under Sections.
5. In a section whose sublocation has placeholders, slots or sealable
   children, expand the "Suggested lines" panel and click save on one
   or more suggestions; the saved lines appear in the section's line
   list.
6. Use the "Add line" form in a section to add one line of each type:
   present, slot, number (fill amber-below 1250 and red-below 1000
   for an O2 gauge), seal (pick a sealable location), verify_contents.
   The number line shows "amber < 1250 . red < 1000" on re-render.
7. Sign out, sign in as a crew member of the same org. /checks shows
   the template, its fields and sections, but has no create box, no
   add/remove forms and no delete button.
8. Delete a line, section, field or the whole template as the admin;
   the removed items disappear on re-render.
9. Optional: create a second template with a category filter filled
   in (partial check) and confirm the card shows "partial (<filter>)".

## Notes
- Branch: slice-06-check-builder off main (after slices 01-05
  merged).
- 2026-12-01: design settled. Line types live on one table
  (check_template_lines) with nullable type-specific columns and a
  CHECK constraint per type, rather than five child tables —
  simpler to read back; there is no running-check state yet, so no
  state-machine constraints apply.
- 2026-12-01: rpc.ts check wrappers added; 12 new rpc.spec.ts tests, all pass.
- 2026-12-01: actions/checks.ts finalized (suggestSectionLines typed); 13 spec tests pass.

- 2026-12-01: /checks page (+page.svelte) fixed and complete: member read gate, admin write gate, template list + create/rename/delete. Sections block now has a proper empty-state if/else; svelte-check 0 errors.

- 2026-12-01: /checks editor: sublocation dropdown now filtered to descendants of the template's target location (sublocationOptionsFor helper); pre-filled suggestions from placeholders/slots/sealable children already present in the page; svelte-check 0 errors.

- 2026-12-01: Home page already had the Checks link at line 29 of +page.svelte; confirmed present. svelte-check 0 errors.
- 2026-12-01: commit gate passed: svelte-check 0 errors (1 warning), vitest 100/100 passed, Playwright 29/29 passed; e2e spec tests/checks.e2e.ts (2 tests) included. Branch pushed, not merged.
