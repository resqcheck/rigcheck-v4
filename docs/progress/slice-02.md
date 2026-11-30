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

## Clone step (added 2026-12-01)
Add the missing piece of spec step 2: clone a location's layout. One admin-gated
RPC copies a subtree (names, types, nesting, sort order) under a new parent.
- [ ] Progress file update + commit
- [x] Migration: clone_location RPC (level-by-level subtree copy, status
      object, duplicate-name refusal at root and per level); apply with
      ON_ERROR_STOP (20261130142421; duplicate names stay RPC-checked, no
      new table constraint — a CHECK cannot reference the table itself)
- [x] Live smoke test as app role (SET ROLE authenticated + jwt claim):
      clone ok (count 3) + duplicate-name refusal + cross-org + crew
      refusal; test rows cleaned
- [x] rpc.ts: cloneLocation wrapper + rpc.spec.ts test
- [x] actions/locations.ts: cloneLocation + error label; + action test
- [x] /locations page: Clone form in admin Edit section
- [x] Playwright e2e: clone a 3-level vehicle, copy matches, editing the
      copy does not change the original; duplicate-name error path
- [x] Commit gate: svelte-check 0 errors, full vitest (32) + Playwright
      (15) suites
- [x] docs/decisions.md + docs/lessons.md appends, manual browser steps;
      stop for Tom's check

## Manual browser test steps for Tom (clone step)
1. Sign in as an admin, open /locations. Build Ambulance 1A (vehicle) at
   top level; add External compartment 1 (compartment) under it; add
   Internal cabinet 1 (cabinet) under the compartment.
2. In the Edit section, open the Ambulance 1A card. In the "Clone as"
   row: type "Ambulance 1B" in the name box, leave the parent select
   at "— top level —", click "Clone layout". The tree now shows both
   vehicles, each with the same compartment and cabinet underneath.
3. Try the same clone again with the name "Ambulance 1B" — the red
   flash "A location with that name already exists under that parent."
   appears and nothing new is added.
4. Rename the copy: in the Ambulance 1B card, rename it to "Ambulance
   1B (new rig)". The original Ambulance 1A and its children are
   untouched.
5. Refresh: both trees persist.

## Stop
Clone step complete. Stopping for Tom's check before merging.

## Manual browser test steps for Tom (original tree step)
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
