# Decisions log

## Slice 01
- 2026-11-30: All membership role/active checks must use the caller's own row (auth.getUser() + eq user_id). RLS lets every member read admin rows in their org, so an unfiltered limit(1) can return an admin row and wrongly grant access. Reason: the RLS read policy is intentional (admins need to read org_members), but the app layer must disambiguate which row belongs to the signed-in user.
- 2026-11-30: The Deactivate button and the role select are disabled in the UI when the target is the last remaining active admin. Reason: the RPC already enforces last_admin_lockout; the UI block gives immediate feedback so the admin knows why the action is refused without waiting for a server round-trip.
- 2026-11-30: /account page uses SSR (no MPA layout) because the changePassword action relies on server-rendered form data for flash messages; MPA mode (ssr: false) re-renders without the form prop and drops the flash. Playwright config defaults to port 4321 with TEST_BASE_PORT env override and reuseExistingServer=true so tests can run against an already-started preview server.

## Slice 02
- 2026-12-01: Locations are org-scoped with membership RLS read (every active member reads the tree) and admin-gated writes via the p_caller RPC pattern. Reason: the tree must be visible to all members (a medic needs to see where seals live) but only admins restructure it; the DB gate enforces this, the UI hiding is convenience only.
- 2026-12-01: The /locations read gate (currentMember) accepts any active member, while the write actions (currentAdmin) redirect non-admins to /home. Reason: read and write are separated so a crew user gets the tree without edit controls; the gate split matches the RLS policy (read-all, write-admin) and the admin-gated RPCs.
- 2026-12-01: Cloning a location's layout is one admin-gated RPC (clone_location) that copies the whole subtree as a sibling under a chosen parent, keeping names, types, nesting and sort order; duplicate sibling names are refused by the RPC itself (no new table constraint), so a failed copy writes nothing. Reason: Postgres CHECK constraints cannot reference the table itself, and the spec only requires the copy to be refused, not to be constraint-enforced.
2026-11-30: Slice 03 (items and stock) complete. items table + 3 item RPCs, stock + stock_movements tables + 3 stock RPCs, /items page (admin), /inventory page with location filters, colors, movement history. All 47 vitest + 20 Playwright tests pass; svelte-check 0 errors.

## Slice 04
- 2026-12-01: Placeholder and slot writes go through 6 admin-gated SECURITY DEFINER RPCs (add_placeholder, delete_placeholder, add_slot, update_slot, set_slot_item, delete_slot) that return status objects instead of raising. DML on the three new tables is revoked from anon, authenticated and service_role at the GRANT level. Reason: the spec explicitly requires admin-only edits via RPCs with status objects, matching the pattern from slices 01-03.
- 2026-12-01: clone_location copies placeholders and slots alongside the location subtree; slot current_item is cleared on the copy because it pointed at the source's context. Reason: a copy of a location layout should not assert that a specific item is currently in the new location; the admin sets it by hand after cloning.
- 2026-12-01: delete_item is now guarded by placeholder_in_use and slot_in_use checks in addition to has_stock. Reason: deleting an item that appears in a placeholder or slot allowed list would orphan those rows; the RPC refuses before the delete, consistent with the existing has_stock guard.

## 2026-11-30 slice 05 — containers and seals
- locations gains a sealable boolean flag; add_location accepts p_sealable (default false).
- clone_location now copies the sealable flag; seal numbers and needs_restock are never copied.
- set_location_parent writes a location_moves row when the moved location is sealable.
- location_seals is append-only: event_type is 'seal' or 'break'; no UPDATE/DELETE grants.
- seal_status_view (security_invoker) derives current status from the latest event per location.
- break_seal sets needs_restock=true; seal_location clears it. Resealing is just another seal event.
- Seal/break/sealable toggle are admin-gated RPCs returning status objects (same pattern as slices 01-04).
- 2026-12-01: set_location_parent writes a location_moves row for EVERY re-parent, not only sealable containers. Reason: the spec says every container move is logged; a plain-location re-parent changes the tree the same way, so it is logged with the same row shape (location, from parent, to parent, who, when, reason).

## Slice 06
- 2026-12-01: All 10 check-template RPCs (create/update/delete template, add/delete field, add/delete section, add/delete line) are admin-gated SECURITY DEFINER functions returning status objects; DML on the four new tables is revoked from anon, authenticated and service_role at the GRANT level. Reason: same p_caller pattern as slices 01-05; a failed write must write nothing.
- 2026-12-01: /checks is readable by every active member (RLS read policy on the four tables); the UI hides the edit forms for non-admins, and the server action gates (currentAdmin) redirect non-admins to /checks. Reason: matching slice 02's locations read/write split; the DB gate is the enforcement point, UI hiding is convenience.
- 2026-12-01: Suggested section lines are generated at creation time from the sublocation's live placeholders, slots and sealable children and saved as ordinary check_template_lines rows; they are not stored as a separate suggestion entity. Reason: once saved they are editable/removable exactly like hand-added lines, and the running-check UI in slice 07 only needs to read check_template_lines.
- 2026-12-01: e2e pre-fill test opens the collapsed <details> suggestions panel before clicking "save" so the button is rendered in the DOM; the five line types are asserted via the type-badge spans only, not all line spans. Reason: content of a closed <details> is not rendered, and label spans like "1 in slot" would false-match the slot-type filter.
