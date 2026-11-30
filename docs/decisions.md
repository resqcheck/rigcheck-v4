# Decisions log

## Slice 01
- 2026-11-30: All membership role/active checks must use the caller's own row (auth.getUser() + eq user_id). RLS lets every member read admin rows in their org, so an unfiltered limit(1) can return an admin row and wrongly grant access. Reason: the RLS read policy is intentional (admins need to read org_members), but the app layer must disambiguate which row belongs to the signed-in user.
- 2026-11-30: The Deactivate button and the role select are disabled in the UI when the target is the last remaining active admin. Reason: the RPC already enforces last_admin_lockout; the UI block gives immediate feedback so the admin knows why the action is refused without waiting for a server round-trip.
- 2026-11-30: /account page uses SSR (no MPA layout) because the changePassword action relies on server-rendered form data for flash messages; MPA mode (ssr: false) re-renders without the form prop and drops the flash. Playwright config defaults to port 4321 with TEST_BASE_PORT env override and reuseExistingServer=true so tests can run against an already-started preview server.

## Slice 02
- 2026-12-01: Locations are org-scoped with membership RLS read (every active member reads the tree) and admin-gated writes via the p_caller RPC pattern. Reason: the tree must be visible to all members (a medic needs to see where seals live) but only admins restructure it; the DB gate enforces this, the UI hiding is convenience only.
- 2026-12-01: The /locations read gate (currentMember) accepts any active member, while the write actions (currentAdmin) redirect non-admins to /home. Reason: read and write are separated so a crew user gets the tree without edit controls; the gate split matches the RLS policy (read-all, write-admin) and the admin-gated RPCs.
