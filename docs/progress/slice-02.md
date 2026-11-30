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
- [x] rpc.ts: location wrappers (addLocation, renameLocation, setLocationParent,
      deleteLocation)
- [x] Pure tree helper + vitest (flatten rows to nested tree, mocked client)
- [x] /locations page: load all locations of the org, nested tree view;
      add / nest / rename / delete forms gated to admins in the UI
- [x] Nav: "Locations" link for all signed-in members
- [x] Playwright e2e: admin builds nested tree; crew reads tree; crew has no
      edit controls and their direct RPC call is silently refused (0 rows,
      no error row); cross-org isolation
- [x] Commit gate: svelte-check 0 errors, full vitest + Playwright suites
- [x] docs/decisions.md + docs/lessons.md appends (<=8 lines each), manual
      browser steps; stop for Tom's check

## Notes
- Migration 20261130134419_locations.sql applied to dev DB; smoke-tested as
  authenticated role (SET ROLE + jwt claim): RLS read OK, cross-org denial,
  each write RPC ok + each refusal (cycle, bad_type, not_an_active_admin,
  has_children). Org cleaned to 0 rows after smoke.
- svelte-check: 0 errors, 17 warnings (all pre-existing state_referenced_locally
  pattern shared with account/home/layout).
- vitest: 27 passed (locations.spec 4 + rpc.spec 7 + users.spec 16).
- Playwright: 14 passed (3 new locations + 11 existing).

## Manual browser test steps for Tom
1. Sign in as an admin, open /locations. Add "Headquarters" (building) top-level.
2. Add "Repository" (repository) under Headquarters; add "Cabinet" (cabinet)
   under Repository; add "Bag" (bag) under Cabinet. The Tree section shows the
   nested, indented tree.
3. In the Edit section: rename Repository -> Repository 2; move Bag up to
   directly under Headquarters; delete Cabinet (now childless). Delete button
   on Headquarters is disabled (still has children).
4. Sign out, sign in as a crew user: the tree is readable but the Add and Edit
   sections are absent.
5. Refresh as admin: the tree persists.

## Stop
Slice 02 complete. Stopping for Tom's check before merging.
