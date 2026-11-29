// Shared fixture helpers for Playwright e2e tests.
//
// Rules the tests follow:
// - Every test creates its own agency with a unique code where unique
//   constraints apply, and never relies on another test's leftovers.
// - RLS denial is silent: assert 0 rows matched and data unchanged, not
//   that an error was raised.
// - Admin grants in fixtures come from the app's own RPC, never a hand-
//   kept list. Direct service_role inserts are used only for seed data
//   (second admins, crew users) where the app layer would gate the call.
import { chromium, type Browser, type BrowserContext } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.PUBLIC_SUPABASE_URL ?? '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

export const service = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

let counter = 0;
export function uid(prefix: string): string {
	counter += 1;
	const salt = String(Date.now() % 1_000_000_000).slice(-6);
	return `${prefix}${salt}${counter}`;
}

export function authEmail(username: string, code: string): string {
	return `${username.toLowerCase()}@${code.toLowerCase()}.rigcheck.local`;
}

export interface Fixture {
	code: string;
	name: string;
	admin: { username: string; displayName: string; password: string };
}

export function makeFixture(): Fixture {
	const code = uid('smk').slice(0, 10);
	return {
		code,
		name: `E2E ${code}`,
		admin: { username: `admin${Date.now().toString().slice(-5)}`, displayName: 'Chuck', password: 'Smoke123!' }
	};
}

// Sign up an agency through the UI. Returns the logged-in context.
export async function signupAgency(browser: Browser, fixture: Fixture): Promise<BrowserContext> {
	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto('/signup');
	await page.fill('input[name="name"]', fixture.name);
	await page.fill('input[name="code"]', fixture.code);
	await page.fill('input[name="username"]', fixture.admin.username);
	await page.fill('input[name="displayName"]', fixture.admin.displayName);
	await page.fill('input[name="password"]', fixture.admin.password);
	await page.click('button[type="submit"]');
	await page.waitForURL('/home');
	return context;
}

export async function loginAs(browser: Browser, code: string, username: string, password: string) {
	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto('/login');
	await page.fill('input[name="agencyCode"]', code);
	await page.fill('input[name="username"]', username);
	await page.fill('input[name="password"]', password);
	await page.click('button[type="submit"]');
	return { context, page };
}

export async function launchBrowser() {
	return chromium.launch();
}

// Seed a second admin on the org directly into org_members (service_role
// keeps table DML for the create_agency_user sign-up path; we reuse it
// here for fixtures because the admin-gated RPCs require a session).
export async function seedSecondAdmin(fixture: Fixture, username: string, displayName: string) {
	const created = await service.auth.admin.createUser({
		email: authEmail(username, fixture.code),
		password: 'Smoke123!',
		email_confirm: true,
		user_metadata: { username, agency_code: fixture.code, display_name: displayName }
	});
	const userId = created.data?.user?.id;
	const { data: orgs } = await service.from('orgs').select('id').eq('code', fixture.code).limit(1);
	const orgId = orgs?.[0].id;
	if (!userId || !orgId) throw new Error('could not seed second admin');
	const { error } = await service
		.from('org_members')
		.insert({ org_id: orgId, user_id: userId, username, display_name: displayName, role: 'admin', active: true });
	if (error) throw new Error('org_members insert failed: ' + error.message);
}

// Add a crew user to the org via direct insert (service_role table DML).
export async function seedCrewUser(fixture: Fixture, username: string, displayName: string) {
	const created = await service.auth.admin.createUser({
		email: authEmail(username, fixture.code),
		password: 'Smoke123!',
		email_confirm: true,
		user_metadata: { username, agency_code: fixture.code, display_name: displayName }
	});
	const userId = created.data?.user?.id;
	const { data: orgs } = await service.from('orgs').select('id').eq('code', fixture.code).limit(1);
	const orgId = orgs?.[0].id;
	if (!userId || !orgId) throw new Error('could not seed crew user');
	const { error } = await service
		.from('org_members')
		.insert({ org_id: orgId, user_id: userId, username, display_name: displayName, role: 'crew', active: true });
	if (error) throw new Error('org_members insert failed: ' + error.message);
}

// Look up an org id by code.
export async function orgIdForCode(code: string): Promise<string | undefined> {
	const { data } = await service.from('orgs').select('id').eq('code', code).limit(1);
	return data?.[0].id;
}

// Look up a member row by username.
export async function memberByCodeAndUsername(code: string, username: string) {
	const orgId = await orgIdForCode(code);
	if (!orgId) return null;
	const { data } = await service
		.from('org_members')
		.select('*')
		.eq('org_id', orgId)
		.eq('username', username)
		.maybeSingle();
	return data ?? null;
}

// Deactivate a member directly in the DB (used by the deactivated-login test
// so the login page sees the membership flip; the app layer bans the auth
// user separately, which we assert on too).
export async function deactivateMemberInDb(code: string, username: string) {
	const member = await memberByCodeAndUsername(code, username);
	if (!member) throw new Error('member not found');
	const { error } = await service
		.from('org_members')
		.update({ active: false })
		.eq('id', member.id);
	if (error) throw new Error('could not deactivate member: ' + error.message);
	// Also ban the auth user at the auth layer, as the app would.
	// Go duration format: ~5 years in hours.
	const ban = await service.auth.admin.updateUserById(member.user_id, { ban_duration: '43800h' });
	if (ban.error) throw new Error('could not ban the auth user: ' + ban.error.message);
}
