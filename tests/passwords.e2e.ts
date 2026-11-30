import { test, expect, type Page, type Browser } from '@playwright/test';
import { makeFixture, signupAgency, loginAs, seedCrewUser, launchBrowser } from './helpers';

function rowFor(page: Page, username: string) {
	return page.locator('tr', { hasText: username });
}

// Sign a user in with a password set by the admin, in a fresh context,
// proving the auth write landed. Proves the sign-in works; lands on /home.
async function signInAs(browser: Browser, fixture: ReturnType<typeof makeFixture>, username: string, password: string) {
	const { page } = await loginAs(browser, fixture.code, username, password);
	await page.waitForURL('/home');
}

test('admin cannot reset their own password; own row links to My account which works end to end', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await page.goto('/users');

	// The admin reset is NOT offered on the caller's own row; instead the
	// self-change link points at /account.
	const ownRow = rowFor(page, fixture.admin.username);
	await expect(ownRow).toBeVisible();
	await expect(ownRow.getByRole('button', { name: 'Reset password' })).toHaveCount(0);
	const ownChange = ownRow.getByRole('link', { name: 'Change my password' });
	await expect(ownChange).toBeVisible();
	await expect(ownChange).toHaveAttribute('href', '/account');

	// The "Reset a password" section must not offer the caller as target.
	const resetSection = page.locator('section', { has: page.locator('h2', { hasText: 'Reset a password' }) });
	const options = await resetSection.locator('select[name="targetUserId"] option').allInnerTexts();
	expect(options).not.toContain(fixture.admin.username);

	// Follow the link to the My account page; the change form is always
	// visible there.
	await ownChange.click();
	await page.waitForURL('/account');
	const selfForm = page.locator('form[action*="changePassword"]');
	await expect(selfForm).toBeVisible();

	// Wrong current password is refused server-side, data unchanged.
	await selfForm.locator('input[name="currentPassword"]').fill('Nope123!');
	await selfForm.locator('input[name="newPassword"]').fill('AdminNew-77');
	await selfForm.locator('input[name="confirm"]').fill('AdminNew-77');
	await selfForm.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
	await expect(page.getByText('Current password is incorrect.')).toBeVisible();

	// The successful change keeps the admin signed in on /account and the
	// new password signs in on a fresh context.
	await selfForm.locator('input[name="currentPassword"]').fill(fixture.admin.password);
	await selfForm.locator('input[name="newPassword"]').fill('AdminNew-77');
	await selfForm.locator('input[name="confirm"]').fill('AdminNew-77');
	await selfForm.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
	await expect(page.getByText('Password changed.')).toBeVisible();
	await expect(page).toHaveURL(/\/account/);
	await signInAs(browser, fixture, fixture.admin.username, 'AdminNew-77');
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

test('a user can change their own password on /account and stays signed in', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	await signupAgency(browser, fixture);
	await seedCrewUser(fixture, 'medic', 'Medic');

	// Log in as the seeded crew user in a fresh context.
	const { page } = await loginAs(browser, fixture.code, 'medic', 'Smoke123!');
	await page.waitForURL('/home');

	// The home page has no password fields anymore; the "My account" link
	// is in the header of every signed-in page.
	await expect(page.locator('input[type="password"]')).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'My account' })).toBeVisible();

	// The change form on /account is always visible (no toggle needed).
	await page.goto('/account');
	const form = page.locator('form[action*="changePassword"]');
	await expect(form).toBeVisible();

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

	// The successful change keeps the user on /account (no redirect to
	// login) and the new password works on the next sign-in.
	await form.locator('input[name="currentPassword"]').fill('Smoke123!');
	await form.locator('input[name="newPassword"]').fill('NewPw-456');
	await form.locator('input[name="confirm"]').fill('NewPw-456');
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
	await expect(page.getByText('Password changed.')).toBeVisible();
	await expect(page).toHaveURL(/\/account/);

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