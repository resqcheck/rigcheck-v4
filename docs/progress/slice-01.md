# Slice 01 — agency sign-up, login, Users section

## Checklist
- [x] Progress file + commit
- [x] Scaffold SvelteKit (Svelte 5, TS, Tailwind) with sv CLI
- [x] Add dev deps: vitest, @playwright/test, playwright, supabase js clients
- [x] Env config: .env loading (no committed secrets)
- [x] Supabase clients: browser anon client, service client, admin API helper
- [x] Auth helper: email synthesis, last-admin pure helpers
- [x] Migration: orgs + org_members, grants, RLS, RPCs; apply + smoke-test live
- [x] Sign-up page + server action (create auth user, RPC, rollback)
- [x] Login page (code+user+pass), active check, sign-out when deactivated
- [x] Home page (org name, who, log out)
- [x] Users page: list/create/change role/reset password/deactivate/reactivate actions
- [x] Deactivate bans auth user; reactivate unbans
- [x] vitest: action + helper tests (mocked client); no RLS unit test — RLS covered by Playwright
- [x] Playwright (port 4321): sign-up, login, users flows, RLS, last-admin
- [x] Commit gate: svelte-check 0 errors, full suites pass
- [x] docs/decisions.md + docs/lessons.md appends, manual browser steps

## Move self password change to /account (requested 2026-11-30)
- [x] Progress file + commit
- [x] New /account route: load like /home + changePassword action moved from home
- [x] /account page: name/username + always-visible change-password form
- [x] Header: "My account" link for every signed-in user
- [x] Home: remove password link/form/action entirely
- [x] Users: own row "Change my password" as plain link to /account; drop changeOwn action + inline form
- [x] passwords.e2e.ts: self-change on /account, own-row link check, /home has no password fields; spec then full suite
- [x] commit gate: svelte-check, vitest, playwright full
- [x] commit + manual browser steps

## Fixes (password handling, requested 2026-11-30)
- [ ] users page: "Reset password" disabled on own row + server refuses target = caller
- [ ] /home: "Change my password" form (current/new/confirm, server-verifies current, stays signed in)
- [ ] admin reset: type-or-generate form, visible box + copy until dismissed
- [ ] e2e tests for 1, 2, 3; new specs first (tail -40), then full gate
- [x] commit gate: svelte-check, vitest, playwright full
- [ ] push branch + manual browser steps

## Notes
- [x] Progress file + commit
- [x] Scaffold SvelteKit (sv CLI, Svelte 5, TS, Tailwind v4)  // sv create . minimal ts + tailwindcss + vitest, .npmrc engine-strict
- [x] Add dev deps: vitest (add-on), @playwright/test, @supabase/supabase-js  // chromium installed
- [x] Env config: .env.example committed (keys empty), .env git-ignored, vite.config.ts loads .env into process.env
- [x] Supabase clients: getSupabaseBrowser (anon) + getSupabaseService (service key); admin API used via service.auth.admin in actions
- [x] Auth helper: authEmail (username@code.rigcheck.local), ROLE_OPTIONS, normalizeCode/User in src/lib/auth-helpers.ts
- [x] Migration: 20261129182116 orgs+org_members (grants/RLS/RPCs) + 3 follow-up fixes; applied and verified live in dev DB
- [x] Sign-up: /signup page + createAgency action (auth.admin.createUser, RPC create_agency_user, rollback deletes auth user)
- [x] Login: /login (code+user+pass), checks org_members.active post-sign-in, signs out + "This account is deactivated." when inactive/banned
- [x] Home: /home shows org name + who is signed in, log out button
- [x] Users: /users list + create + changeRole + resetPassword + deactivate + reactivate (admin-gated via RPC p_caller)
- [x] Deactivate bans auth user (ban_duration 43800h); reactivate unbans (ban_duration none)
- [x] vitest: users.spec + rpc.spec cover createUser/changeRole/resetPassword/setMemberActive + auth helpers (mocked client, no RLS unit test — RLS covered by Playwright)
- [x] Playwright (port 4321): sign-up, login, deactivated-login, users flows, non-admin (RLS), last-admin tests — "admin can create..." fixed (waitForURL+reload raced the ?/changeRole 303 MPA navigation; now waits for the row's select to show the new role), all 3 users tests pass
- [x] Commit gate: svelte-check 0 errors, full suites pass  // svelte-check 0 errors, vitest 12 passed, playwright 6 passed after fixing unfiltered limit(1) role check
- [x] docs/decisions.md + docs/lessons.md + manual browser steps  // both files created and committed
