import { test, expect, type Page, type Browser } from '@playwright/test';
import { makeFixture, signupAgency, loginAs, seedCrewUser, launchBrowser } from './helpers';

function rowFor(page: Page, username: string) {
	return page.locator('tr', { hasText: username });
}

// Sign a seeded crew user in with a password the admin set, in a fresh
// context, proving the admin API write landed.
async function signInAs(browser: Browser, fixture: ReturnType<typeof makeFixture>, username: string, password: string) {
	const { page } = await loginAs(browser, fixture.code, username, password);
	await page.waitForURL('/home');
	await expect(page.getByText('Change my password')).toBeVisible();
}

test('cannot reset the logged-in admin own password from the users page', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await page.goto('/users');

	// The per-row reset link on the caller's own row is disabled and
	// points at the home page form.
	const ownRow = rowFor(page, fixture.admin.username);
	await expect(ownRow).toBeVisible();
	const ownReset = ownRow.locator('button', { hasText: 'Reset password' });
	await expect(ownReset).toBeDisabled();
	await expect(ownReset).toHaveAttribute('title', (v) => v!.includes('Change my password'));

	// The "Reset a password" section must not offer the caller as target.
	const resetSection = page.locator('section', { has: page.locator('h2', { hasText: 'Reset a password' }) });
	const options = await resetSection.locator('select[name="targetUserId"] option').allInnerTexts();
	expect(options).not.toContain(fixture.admin.username);

	// Server guard: a forged per-row POST of the caller's own id is
	// refused with the message pointing at the home page.
	await ownRow.locator('form[action*="rowResetPassword"]').evaluate((f) => f.submit());
	await page.waitForLoadState('networkidle');
	await expect(page.getByText(/You cannot reset your own password/)).toBeVisible();
	await browser.close();
});

test('admin reset (row link) shows the generated password in a box until dismissed', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	await signupAgency(browser, fixture);
	await seedCrewUser(fixture, 'medic', 'Medic');

	const { page } = await loginAs(browser, fixture.code, fixture.admin.username, fixture.admin.password);
	await page.goto('/users');

	const row = rowFor(page, 'medic');
	await expect(row).toBeVisible();
	await row.locator('button', { hasText: 'Reset password' }).click();
	await page.waitForLoadState('networkidle');

	// Visible box: readable word-word-word-NN value + copy + dismiss.
	const box = page.locator('div:has(> strong:has-text("New password"))');
	await expect(box).toBeVisible();
	await expect(box.locator('code')).toHaveText(/^[a-z]+-[a-z]+-[a-z]+-\d{2}$/);
	await expect(box.getByRole('button', { name: 'Copy' })).toBeVisible();
	const generated = (await box.locator('code').textContent())!.trim();

	await box.getByRole('button', { name: 'Dismiss' }).click();
	await expect(box).toBeHidden();

	// The generated password is the working one on the target's sign-in.
	await signInAs(browser, fixture, 'medic', generated);
	await browser.close();
});

test('admin typed password in the reset form works on the targets sign-in', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	await signupAgency(browser, fixture);
	await seedCrewUser(fixture, 'nurse', 'Nurse');

	const { page } = await loginAs(browser, fixture.code, fixture.admin.username, fixture.admin.password);
	await page.goto('/users');

	const resetSection = page.locator('section', { has: page.locator('h2', { hasText: 'Reset a password' }) });
	await resetSection.locator('select[name="targetUserId"]').selectOption({ label: 'nurse' });
	await resetSection.locator('input[name="newPassword"]').fill('TypedPw-99');
	await resetSection.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');

	// The typed value shows in the visible box with a copy button.
	const box = page.locator('div:has(> strong:has-text("New password"))');
	await expect(box.locator('code')).toHaveText('TypedPw-99');
	await expect(box.getByRole('button', { name: 'Copy' })).toBeVisible();

	// The typed password works on sign-in for the target user.
	await signInAs(browser, fixture, 'nurse', 'TypedPw-99');
	await browser.close();
});

test('Generate button fills the reset form password field with a readable value', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await page.goto('/users');

	const resetSection = page.locator('section', { has: page.locator('h2', { hasText: 'Reset a password' }) });
	const field = resetSection.locator('input[name="newPassword"]');
	await resetSection.getByRole('button', { name: 'Generate' }).click();
	await expect(field).toHaveValue(/^[a-z]+-[a-z]+-[a-z]+-\d{2}$/);
	await browser.close();
});

test('a user can change their own password from the home page and stays signed in', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	await signupAgency(browser, fixture);
	await seedCrewUser(fixture, 'medic', 'Medic');

	// Log in as the seeded crew user in a fresh context.
	const { page } = await loginAs(browser, fixture.code, 'medic', 'Smoke123!');
	await page.waitForURL('/home');
	await expect(page.getByText('Change my password')).toBeVisible();

	const form = page.locator('form[action*="changePassword"]');
	// Wrong current password is refused server-side, data unchanged.
	await form.locator('input[name="currentPassword"]').fill('Nope123!');
	await form.locator('input[name="newPassword"]').fill('NewPw-456');
	await form.locator('input[name="confirm"]').fill('NewPw-456');
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
	await expect(page.getByText('Current password is incorrect.')).toBeVisible();

	// Mismatched confirmation is refused before any auth call.
	await form.locator('input[name="currentPassword"]').fill('Smoke123!');
	await form.locator('input[name="newPassword"]').fill('NewPw-456');
	await form.locator('input[name="confirm"]').fill('Different-789');
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
	await expect(page.getByText('New password and confirmation do not match.')).toBeVisible();

	// The successful change keeps the user on /home (no redirect to
	// login) and the new password works on the next sign-in.
	await form.locator('input[name="currentPassword"]').fill('Smoke123!');
	await form.locator('input[name="newPassword"]').fill('NewPw-456');
	await form.locator('input[name="confirm"]').fill('NewPw-456');
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
	await expect(page.getByText('Password changed.')).toBeVisible();
	await expect(page).toHaveURL(/\/home/);

	// The old password no longer signs in; the new one does.
	await signInAs(browser, fixture, 'medic', 'NewPw-456');
	const oldCtx = await browser.newContext();
	const oldPage = await oldCtx.newPage();
	await oldPage.goto('/login');
	await oldPage.fill('input[name="agencyCode"]', fixture.code);
	await oldPage.fill('input[name="username"]', 'medic');
	await oldPage.fill('input[name="password"]', 'Smoke123!');
	await oldPage.click('button[type="submit"]');
	await expect(oldPage.getByText('Sign in failed.')).toBeVisible();
	await browser.close();
});