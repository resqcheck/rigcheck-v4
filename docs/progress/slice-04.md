# Slice 04 — placeholders and either-or slots

## Scope
Step 4 of the spec build order only:
- Placeholder items at a location: an expected quantity, not hard-tracked
  stock — no lots, no movements, nothing deducts ("supposed to be here: 4 NRB").
- Either-or slots: a slot at a location with a list of allowed items
  ("Scoop or Reeves: 1"). Stores which allowed item is currently there
  (nullable), set by hand for now (checks will set it later).
- Inventory page shows placeholders and slots per location, visually
  distinct from tracked stock ("expected" label).
- Both are copied when a location layout is cloned (update clone_location).
- Admin-only edits, RPCs with status objects, RLS by org.
Decision (confirmed by Tom 2026-12-01): slot allowed items live in a
slot_allowed_items table with item_id FKs into items; delete_item is
guarded while placeholders or slots reference the item.

## Checklist
- [x] Progress file + commit
- [x] Migration 1: location_placeholders + location_slots + slot_allowed_items
      tables, grants, RLS (member read / admin write), admin-gated RPCs
      (add_placeholder, delete_placeholder, add_slot, update_slot,
      set_slot_item, delete_slot); apply with ON_ERROR_STOP
- [x] Migration 2: guard delete_item (placeholder_in_use /
      slot_in_use), rewrite clone_location to copy placeholders + slots
      (+ allowed items, current_item cleared); apply with ON_ERROR_STOP
- [x] Live smoke test as app role (SET ROLE authenticated + jwt claim): RLS read ok; every RPC ok path + every refusal; clone copy verified (1 ph, 2 slots, 3 allowed items)
- [x] rpc.ts: placeholder + slot wrappers + rpc.spec.ts tests
- [x] actions/placeholders.ts wrappers with error labels (+ spec test)
- [x] /inventory: placeholders + slots sections per location ("expected"
      labels), admin forms (add placeholder, add slot with multi-select
      allowed items, set/clear current item, deletes); $derived only
- [x] Playwright e2e tests: CRUD, RLS/permission cases, clone copies
      placeholders + slots
- [x] Commit gate: svelte-check 0 errors, full vitest + Playwright suites
- [ ] docs/decisions.md + docs/lessons.md appends; manual browser steps;
      stop for Tom's check

## Notes
- Branch: slice-04-placeholders off main (after slices 01-03 merged).
- Placeholder display: "supposed to be here: 4 NRB" — expected quantity
  only; no expiration, no movement history.
