# Slice 01 — agency sign-up, login, Users section

## Checklist
- [ ] Progress file + commit
- [ ] Scaffold SvelteKit (Svelte 5, TS, Tailwind) with sv CLI
- [ ] Add dev deps: vitest, @playwright/test, playwright, supabase js clients
- [ ] Env config: .env loading (no committed secrets)
- [ ] Supabase clients: browser anon client, service client, admin API helper
- [ ] Auth helper: email synthesis, last-admin pure helpers
- [ ] Migration: orgs + org_members, grants, RLS, RPCs; apply + smoke-test live
- [ ] Sign-up page + server action (create auth user, RPC, rollback)
- [ ] Login page (code+user+pass), active check, sign-out when deactivated
- [ ] Home page (org name, who, log out)
- [ ] Users page: list/create/change role/reset password/deactivate/reactivate actions
- [ ] Deactivate bans auth user; reactivate unbans
- [ ] vitest: action + helper + RLS tests
- [ ] Playwright (port 4321): sign-up, login, users flows, RLS, last-admin
- [ ] Commit gate: svelte-check 0 errors, full suites pass
- [ ] docs/decisions.md + docs/lessons.md appends, manual browser steps

## Notes
- [x] Progress file + commit
- [x] Scaffold SvelteKit (sv CLI, Svelte 5, TS, Tailwind v4)  // sv create . minimal ts + tailwindcss + vitest, .npmrc engine-strict
- [x] Add dev deps: vitest (add-on), @playwright/test, @supabase/supabase-js  // chromium installed
