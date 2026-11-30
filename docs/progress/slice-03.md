# Slice 03 — items and stock

## Scope
Items catalog (admin) with per-item settings (lot, expiration, serialized).
Stock rows = item + location + manufacturer + distributor + lot + expiration
+ quantity, managed via three RPCs (add_stock, move_stock, remove_stock),
each writing a stock_movements row and updating stock in one transaction.
Inventory page: every stock row with full location path, lot, expiration,
days-until-expiration (computed at read time), quantity; filter by
location (includes everything beneath) and item; expired rows red,
30 days or less amber. Movement history per stock row.
Also: fix all existing svelte-check state_referenced_locally warnings by
deriving page data with $derived. New pages must not introduce these warnings.
Test with the epi routine from the spec: receive 30 epinephrine 1 mg into
Main repository, remove 2 expired from Ambulance 1A, move 2 to Ambulance 1A;
repository ends at 20.

## Checklist
- [x] Progress file + commit
- [x] Migration: items table (org_id, name, category, unit, tracks_lot,
      tracks_expiration, serialized, serial_number, assigned_name) + grants
      + RLS read + admin-gated write RPCs (add_item, update_item_settings,
      delete_item) + grants/revokes on RPCs; apply with ON_ERROR_STOP
- [x] Migration: stock table (org_id, item_id, location_id, manufacturer,
      distributor, lot, expiration, quantity) + stock_movements table
      (org_id, stock_id, item_id, location_id, type, quantity, reason,
      lot, expiration, manufacturer, created_at, actor_id) + grants + RLS
      + admin-gated RPCs add_stock / move_stock / remove_stock + grants;
      apply with ON_ERROR_STOP
- [x] Live smoke test as app role (SET ROLE authenticated + jwt claim):
      RLS read OK, cross-org RLS denial, each RPC ok + each refusal
- [x] rpc.ts: item + stock wrappers (addItem, updateItem, deleteItem,
      addStock, moveStock, removeStock) + rpc.spec.ts tests
- [x] actions/items.ts + actions/stock.ts wrappers with error labels
- [x] /items page: list + add form (name, category, unit, lot/expiry/
      serialized toggles, serial_number + assigned_name when serialized),
      gated to admins; $derived for all page data
- [x] /inventory page: table of all stock rows with item name, full
      location path, lot, expiration, days-until-expiration (computed),
      quantity; filter by location (includes beneath) and item; expired
      red, 30 days or less amber; $derived for all page data
- [x] Inventory row detail: expand/collapse movement history per stock row
- [x] Nav: /items and /inventory links in header
- [x] Fix state_referenced_locally in +layout.svelte, account, home,
      users, locations, login pages (use $derived)
- [x] Playwright e2e: items CRUD, stock add/move/remove, inventory page
      filters + colors, movement history; epi routine test
- [x] Commit gate: svelte-check 0 errors + 0 state_referenced_locally
      warnings, full vitest + Playwright suites
- [ ] docs/decisions.md + docs/lessons.md appends (<=8 lines each),
      manual browser steps; stop for Tom's check

## Notes
- Branch: slice-03-items-stock off main (after slices 01-02 merged).
- The three stock RPCs use the p_caller pattern from slices 01-02.
- add_stock: item must exist, location must exist; quantity >= 1.
  For serialized items quantity must be exactly 1.
- move_stock: lot and expiration travel with the move. Can't move more
  than on hand.
- remove_stock: reason in (expired, used, damaged, other). Can't remove
  more than on hand.
- days_until_expiration = (expiration_date - today)::int, computed in
  the inventory query, never stored.

- 2026-11-30: migrations 20261130181037_items.sql and 20261130181329_stock.sql applied with ON_ERROR_STOP; items/stock RLS verified as app role; all six RPCs smoke-tested (ok paths, every refusal, cross-org, non-admin).
- 2026-11-30: rpc.ts item + stock wrappers (addItem, updateItem, deleteItem, addStock, moveStock, removeStock) with RpcResult item_id/stock_id/movement_id fields; actions/items.ts + actions/stock.ts with plain-language error labels; vitest specs for both pass.
- 2026-11-30: /items + /inventory pages, movement history route, nav links; state_referenced_locally warnings fixed with derived.
- 2026-11-30: Playwright e2e tests for items CRUD, stock add/move/remove, inventory filters + colors, movement history, epi routine (tests/items-stock.e2e.ts).
- 2026-12-01: Slice 03 complete and pushed to slice-03-items-stock. All 47 vitest + 20 Playwright tests pass; svelte-check 0 errors, 0 state_referenced_locally warnings. Branch pushed, awaiting Tom's browser check and merge.
