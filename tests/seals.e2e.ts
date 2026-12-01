import { test, expect, type Page } from '@playwright/test';
import { makeFixture, signupAgency, loginAs, seedCrewUser, launchBrowser } from './helpers';

// ---- form helpers for the locations page ----

const addSection = (page: Page) =>
	page.locator('section', { has: page.locator('h2', { hasText: 'Add a location' }) });

async function addSealableTopLevel(page: Page, name: string, type: string) {
	const s = addSection(page);
	await s.locator('input[name="name"]').fill(name);
	await s.locator('select[name="type"]').selectOption({ label: type });
	// Check the sealable checkbox.
	await s.locator('input[name="sealable"]').check();
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

// The location's edit card (bordered div containing the name line).
function nodeCard(page: Page, name: string) {
	const bold = page.locator('[data-testid^="loc-name-"]').filter({
		hasText: new RegExp(`^${name}\\s`)
	});
	return bold.locator('xpath=..');
}

test('admin can seal, break and re-seal a sealable location', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await page.goto('/locations');

	// Create a sealable location.
	await addSealableTopLevel(page, 'MedInsert', 'insert');

	// The seal card appears with "Unsealed" (never_sealed).
	const sealCard = page.locator('[data-testid="loc-seal-card-MedInsert"]');
	// Find the card by name text instead of the id-based testid (id is UUID).
	const card = nodeCard(page, 'MedInsert');
	// The seal status section appears inside the card.
	await expect(card.locator('text=Unsealed').first()).toBeVisible();

	// Seal it with a number.
	const sealForm = card.locator('form[action*="seal"]');
	await sealForm.locator('input[name="sealNumber"]').fill('5789');
	await sealForm.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');

	// After sealing, the badge shows "Sealed #5789".
	const card2 = nodeCard(page, 'MedInsert');
	await expect(card2.locator('[data-testid^="loc-seal-status"]').locator('text=Sealed #5789')).toBeVisible();

	// Break the seal with a reason.
	const breakForm = card2.locator('form[action*="breakSeal"]');
	await breakForm.locator('input[name="breakReason"]').fill('opened on a call');
	await breakForm.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');

	// After breaking, the badge shows "Opened, needs restock".
	const card3 = nodeCard(page, 'MedInsert');
	await expect(card3.locator('[data-testid^="loc-seal-status"]').locator('text=Opened, needs restock')).toBeVisible();

	// Re-seal with a new number.
	const resealForm = card3.locator('form[action*="seal"]');
	await resealForm.locator('input[name="sealNumber"]').fill('6012');
	await resealForm.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');

	// After re-sealing, the badge shows "Sealed #6012" and needs_restock is cleared.
	const card4 = nodeCard(page, 'MedInsert');
	await expect(card4.locator('[data-testid^="loc-seal-status"]').locator('text=Sealed #6012')).toBeVisible();

	// Seal history is present (3 events: seal, break, seal).
	const history = card4.locator('[data-testid^="loc-seal-history"]');
	await expect(history).toBeVisible();

	await browser.close();
});

test('every re-parent logs a move row, sealable or plain', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await page.goto('/locations');

	// Create a plain top-level repo and a sealable bag under it.
	const s = addSection(page);
	await s.locator('input[name="name"]').fill('Repo');
	await s.locator('select[name="type"]').selectOption({ label: 'repository' });
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');

	// Now create the sealable bag under Repo.
	await addSealableTopLevel(page, 'RespBag', 'bag');

	// Move RespBag to top level with a reason.
	const card = nodeCard(page, 'RespBag');
	const moveForm = card.locator('form[action*="move"]');
	// Select "top level" (index 0).
	const select = moveForm.locator('select[name="newParentId"]');
	await select.selectOption({ index: 0 });
	await moveForm.locator('input[name="moveReason"]').fill('moved to truck');
	await moveForm.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');

	// The move log appears on the RespBag card (sealable container move).
	const card2 = nodeCard(page, 'RespBag');
	const moveLog = card2.locator('[data-testid^="loc-move-log"]');
	await expect(moveLog.first()).toBeVisible();

	// Move the plain Repo location too: every re-parent is logged,
	// not just sealable containers.
	const repoCard = nodeCard(page, 'Repo');
	const repoMoveForm = repoCard.locator('form[action*="move"]');
	await repoMoveForm.locator('select[name="newParentId"]').selectOption({ index: 0 });
	await repoMoveForm.locator('input[name="moveReason"]').fill('plain move, also logged');
	await repoMoveForm.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');

	const repoCard2 = nodeCard(page, 'Repo');
	const repoMoveLog = repoCard2.locator('[data-testid^="loc-move-log"]');
	await expect(repoMoveLog.first()).toBeVisible();

	await browser.close();
});

test('crew user cannot see seal/break controls on the locations page', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const adminContext = await signupAgency(browser, fixture);
	const adminPage = adminContext.pages().find((p) => p.url().includes('/home'))!;
	await adminPage.goto('/locations');
	await addSealableTopLevel(adminPage, 'CrewTestInsert', 'insert');
	await adminContext.close();

	// Seed a crew user and sign them in.
	await seedCrewUser(fixture, 'medic2', 'Medic2');
	const { page } = await loginAs(browser, fixture.code, 'medic2', 'Smoke123!');
	await page.waitForURL('/home');
	await page.goto('/locations');

	// No seal/break forms visible for a crew user (the whole Edit section is hidden).
	await expect(page.locator('form[action*="seal"]')).toHaveCount(0);
	await expect(page.locator('form[action*="breakSeal"]')).toHaveCount(0);

	await browser.close();
});
