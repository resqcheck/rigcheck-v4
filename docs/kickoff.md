# Kickoff — build step 1 only

Read .clinerules, then docs/spec.md. The spec describes the whole product so you
understand where this is going. You build ONLY step 1 below. Do not design or build
anything from later steps. No extra tables, screens or features. If you think something
is missing, say so in one sentence and carry on without it.

## Step 1: log in, create an agency, Users section

Stack: SvelteKit (Svelte 5, TypeScript), Tailwind, self-hosted Supabase, vitest,
Playwright on its own port (not 5173). Scaffold with the official sv CLI.

Supabase connection values are in .env (PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY,
SUPABASE_SERVICE_ROLE_KEY, SUPABASE_DB_URL). Never print or commit them.

What to build:
1. Create agency: a sign-up page with agency name, agency code (short, unique, e.g. "fda"),
   admin username, display name and password. It creates the agency and its first user
   as admin.
2. Log in: agency code + username + password. Supabase Auth needs an email, so each
   user's auth email is generated as <username>@<agency_code>.rigcheck.local. Users
   never see or type an email.
3. Users section (admin only): list users; create a user (username, display name,
   password, role); change role; reset password; deactivate. Creating users and
   resetting passwords run server-side with the service role key.
4. Roles: admin, supervisor, crew. Stored per user per agency. Permissions come later.
5. A home page after login that shows the agency name and who's logged in, with a
   log-out button.

Data: orgs (name, code) and org_members (org_id, user_id, username, display_name, role,
active). Username unique per org. RLS: members see only their own org; only admins can
change org_members.

## How to work
- Before writing any code, list what you'll build in 10 lines or fewer and wait for my OK.
- Then build it. When done, give me browser test steps and stop.
