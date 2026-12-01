# Slice 05 — moving containers and seals

## Scope
Step 5 of the spec build order only (Containers and seals; Routines: insert
exchange). No check builder, no purchase orders, nothing from later steps.

- Sealable flag on locations (cabinet, bag, insert per spec example).
  Cloning copies the flag, never seal numbers.
- Moving a container: re-parenting a location moves everything inside it
  (sublocations, stock, placeholders, slots); every container move is
  logged in the append-only location_moves table
  (location, from parent, to parent, who, when, reason).
- Seals: seal_location (seal number, who, when) on a sealable location;
  break_seal (who, when, reason) sets the location unsealed;
  reseal with a new number. Full per-location seal history, append-only.
- Container status shown on the location: Sealed #5789 (by, when) /
  Unsealed / Opened, needs restock. Breaking a seal on an insert (or the
  whole location) marks it "opened, needs restock"; resealing clears it.
- Seal status + history shown on /locations and /inventory.
- Permissions: admins can seal, break and reseal for now
  (role-based permissions come later).

## Design notes (from docs/spec.md, confirmed build order step 5)
- location_seals: append-only event table, one row per seal or break,
  with an event_type check constraint. No UPDATE/DELETE at the GRANT
  level; corrections are new rows.
- Current status is derived from the latest event per location
  (security_invoker view), never stored — matches the "compute at read
  time" rule.
- needs_restock flag on locations: set true by break_seal, cleared by
  seal_location. It is not copied by clone_location.
- set_location_parent writes one location_moves row for EVERY re-parent,
  sealable or not (spec: every container move is logged). A plain
  location move (building, bin) is logged the same way.
- Seals/breaks are admin-gated RPCs with status objects, matching the
  slice 01-04 pattern (DML revoked from anon/authenticated/service_role).

## Checklist
- [x] Progress file + commit
- [x] Migration 1: locations.sealable + locations.needs_restock columns,
      location_seals table + RLS + grants, location_moves table + RLS +
      grants, seal_status view; apply with ON_ERROR_STOP
- [x] Migration 1 continued: seal_location, break_seal, set_sealable
      RPCs; apply + live smoke test as app role (SET ROLE authenticated +
      jwt claim)
- [x] Migration 2: set_location_parent logs location_moves for sealable
      containers; apply + smoke test
- [x] Migration 3: clone_location copies the sealable flag (never seal
      numbers, never needs_restock); apply + verify copy has no seal rows
- [x] rpc.ts: seal wrappers + rpc.spec.ts tests
- [x] actions/seals.ts wrappers with error labels (+ spec test)
- [x] /locations: sealable flag on add form, seal/break forms + current
      seal status + history per location card (admin)
- [x] /inventory: seal status + history for the filtered location (read
      for all members, admin forms only)
- [x] Playwright e2e tests: seal/break/reseal lifecycle, container move
      log row, clone copies flag not seals, RLS/permission cases
- [x] Commit gate: svelte-check 0 errors, full vitest (75 tests) passed
- [x] docs/decisions.md + docs/lessons.md appends; manual browser steps;
      stop for Tom's check
- [x] Fix: set_location_parent logs EVERY re-parent (new migration, apply,
      smoke-test as app role)
- [x] Update rpc.ts comment (rpc.spec.ts unchanged: same call shape)
- [x] Update e2e move test: plain location move also logged
- [x] Update docs/decisions.md entry + docs/progress/slice-05.md design note
- [x] Commit gate: svelte-check 0 errors, full vitest, full Playwright
- [ ] Commit + push branch slice-05-containers-seals

## Notes
- Branch: slice-05-containers-seals off main (after slices 01-04 merged).
- 2026-11-30: Migration 1 applied + smoke-tested. View status is
  derived from latest event per location; the case-when in the view
  uses `le.event_id is not null` guard on the outer case branch so a
  broken location does not fall through to "sealed".
