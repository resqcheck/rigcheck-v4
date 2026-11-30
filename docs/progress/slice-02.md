# Slice 02 — location tree

## Scope
Add, nest and rename locations in an org-scoped tree. All members can read the
tree; only active admins can add, nest (change parent), rename or delete.
No items, stock, seals, checks, clone or unit/shift labels in this slice.

## Checklist
- [x] Progress file + commit
- [x] Migration: locations table (org_id, parent_id self-FK, name, type check,
      sort_order, created_at) + indexes + grants + RLS read policy
- [x] Migration: admin-gated write RPCs add/rename/set_parent/delete_location,
      p_caller pattern from slice 01; apply with ON_ERROR_STOP
- [x] Live smoke test as app role (SET ROLE authenticated + jwt claim):
      RLS read OK, cross-org RLS denial, each write RPC OK + each refusal
- [ ] rpc.ts: location wrappers (addLocation, renameLocation, setLocationParent,
      deleteLocation)
- [ ] Pure tree helper + vitest (flatten rows to nested tree, mocked client)
- [ ] /locations page: load all locations of the org, nested tree view;
      add / nest / rename / delete forms gated to admins in the UI
- [ ] Nav: "Locations" link for all signed-in members
- [ ] Playwright e2e: admin builds nested tree; crew reads tree; crew has no
      edit controls and their direct RPC call is silently refused (0 rows,
      no error row); cross-org isolation
- [ ] Commit gate: svelte-check 0 errors, full vitest + Playwright suites
- [ ] docs/decisions.md + docs/lessons.md appends (<=8 lines each), manual
      browser steps; stop for Tom's check

## Notes
(none yet)
