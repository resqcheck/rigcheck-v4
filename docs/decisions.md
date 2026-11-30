# Decisions log

## Slice 01
- 2026-11-30: All membership role/active checks must use the caller's own row (auth.getUser() + eq user_id). RLS lets every member read admin rows in their org, so an unfiltered limit(1) can return an admin row and wrongly grant access. Reason: the RLS read policy is intentional (admins need to read org_members), but the app layer must disambiguate which row belongs to the signed-in user.
- 2026-11-30: The Deactivate button and the role select are disabled in the UI when the target is the last remaining active admin. Reason: the RPC already enforces last_admin_lockout; the UI block gives immediate feedback so the admin knows why the action is refused without waiting for a server round-trip.
- 2026-11-30: /account page uses SSR (no MPA layout) because the changePassword action relies on server-rendered form data for flash messages; MPA mode (ssr: false) re-renders without the form prop and drops the flash. Playwright config defaults to port 4321 with TEST_BASE_PORT env override and reuseExistingServer=true so tests can run against an already-started preview server.
