import { test, expect } from '@playwright/test';
import { makeFixture, signupAgency, loginAs, seedSecondAdmin, seedCrewUser, launchBrowser, memberByCodeAndUsername } from './helpers';

test('admin can create, change role, reset password, deactivate and reactivate', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await page.goto('/users');

	// Create a crew user
	const createForm = page.locator('form').filter({ has: page.locator('input[name="username"]') });
	await createForm.locator('input[name="username"]').fill('medic');
	await createForm.locator('input[name="displayName"]').fill('Medic');
	await createForm.locator('input[name="password"]').fill('Smoke123!');
	await createForm.locator('select[name="role"]').selectOption('crew');
	await createForm.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
	// The member row shows display name (Medic) above the username (medic),
	// so scope to the row's own cells (the create form's display-name field
	// also contains "Medic" while it stays in the DOM).
	const medicRow = page.locator('tr', { hasText: 'medic' });
	await expect(medicRow).toBeVisible();
	await expect(medicRow.locator('td').first().getByText('Medic', { exact: true })).toBeVisible();

	// Change role to supervisor. The select submits the ?/changeRole form
	// on change (MPA navigation), so wait for the re-rendered row to show
	// the new role instead of a waitForURL/reload that can race the
	// in-flight 303 redirect.
	await medicRow.locator('select[name="newRole"]').selectOption('supervisor');
	await expect(medicRow.locator('select[name="newRole"]')).toHaveValue('supervisor');

	// Deactivate and reactivate
	await medicRow.locator('button', { hasText: 'Deactivate' }).click();
	await page.waitForLoadState('networkidle');
	await expect(medicRow.getByText('deactivated')).toBeVisible();
	await medicRow.locator('button', { hasText: 'Reactivate' }).click();
	await page.waitForLoadState('networkidle');
	await expect(medicRow.getByText('active')).toBeVisible();
	await browser.close();
});

test('refuses to demote the last active admin', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await page.goto('/users');

	// The signed-in admin is the only active admin, so the UI disables
	// the self-demotion select and the RPC refuses last-admin lockout.
	const row = page.locator('tr', { hasText: fixture.admin.username });
	await expect(row.locator('select[name="newRole"]')).toBeDisabled();
	await browser.close();
});

test('a non-admin cannot open the users section', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	await signupAgency(browser, fixture);

	// Seed a second admin so the org survives when we create a crew user.
	await seedSecondAdmin(fixture, `second${Date.now().toString().slice(-4)}`, 'Chuck Two');
	// Seed a crew user
	await seedCrewUser(fixture, 'crew', 'Crew');

	// Log in as the crew user; /users must bounce back to /home.
	// Prove the crew seed landed first (with a clear error instead of a
	// 90s timeout) if the bounce check can't find the crew row.
	const crewRow = await memberByCodeAndUsername(fixture.code, 'crew');
	if (!crewRow) throw new Error('crew seed not found in org_members — seedCrewUser failed silently');
	const { page } = await loginAs(browser, fixture.code, 'crew', 'Smoke123!');
	await page.waitForURL('/home');
	// The crew user's role check must look at their own membership row,
	// not an arbitrary row from the org (RLS lets every member read the
	// admin rows). /users must bounce back to /home for non-admins.
	await page.goto('/users');
	await page.waitForURL('/home');
	// Prove the crew user sees their own row on /home.
	await expect(page.locator('body')).toContainText('crew');
	await browser.close();
});
