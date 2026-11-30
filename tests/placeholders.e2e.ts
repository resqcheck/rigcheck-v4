import { test, expect, type Page } from '@playwright/test';
import { makeFixture, signupAgency, loginAs, seedCrewUser, launchBrowser } from './helpers';

// ---- /locations + /items UI helpers (mirrors items-stock.e2e.ts) ----

async function addTopLevel(page: Page, name: string, type: string) {
	await page.goto('/locations');
	const s = page.locator('section', { has: page.locator('h2', { hasText: 'Add a location' }) });
	await s.locator('input[name="name"]').fill(name);
	await s.locator('select[name="type"]').selectOption({ label: type });
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
	await page.goto('/inventory');
}

async function addItem(page: Page, name: string) {
	await page.goto('/items');
	const s = page.locator('section', { has: page.locator('h2', { hasText: 'Add an item' }) });
	await s.locator('input[name="name"]').fill(name);
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
	await page.goto('/inventory');
}

// Select an option by its visible text (substring match on the label).
async function selectByLabel(select: import('@playwright/test').Locator, labelPart: string) {
	const options = await select.locator('option').allInnerTexts();
	const idx = options.findIndex((o) => o.includes(labelPart));
	if (idx < 0) throw new Error(`option containing "${labelPart}" not found; got: ${options.join(', ')}`);
	await select.selectOption({ index: idx });
}

test.describe('slice 04 placeholders + slots', () => {
	let browser: Awaited<ReturnType<typeof launchBrowser>>;

	test.beforeAll(async () => {
		browser = await launchBrowser();
	});

	test.afterAll(async () => {
		await browser.close();
	});

	test('admin can add a placeholder and it appears on the inventory page', async () => {
		const fixture = makeFixture();
		const context = await signupAgency(browser, fixture);
		const page = await context.newPage();

		await addTopLevel(page, 'Amb1', 'repository');
		await addItem(page, 'NRB1');

		// Add a placeholder via the admin form on /inventory.
		const phForm = page.locator('[data-testid="add-placeholder-form"]');
		await selectByLabel(phForm.locator('[data-testid="ph-add-item"]'), 'NRB1');
		await selectByLabel(phForm.locator('[data-testid="ph-add-location"]'), 'Amb1');
		await phForm.locator('[data-testid="ph-add-qty"]').fill('4');
		await phForm.locator('button[type="submit"]').click();
		await page.waitForLoadState('networkidle');

		// The expected section appears with the "expected" label.
		const phRow = page.locator('[data-testid^="ph-row-"]');
		await expect(phRow).toHaveCount(1);
		await expect(phRow.first()).toContainText('expected');
		await expect(phRow.first()).toContainText('NRB1');
		await expect(phRow.first()).toContainText('4');

		// Cleanup: delete it.
		await page.locator('[data-testid^="ph-delete-"]').first().click();
		await page.waitForLoadState('networkidle');
		await expect(page.locator('[data-testid^="ph-row-"]')).toHaveCount(0);

		await context.close();
	});

	test('admin can add a slot with allowed items and set the current item', async () => {
		const fixture = makeFixture();
		const context = await signupAgency(browser, fixture);
		const page = await context.newPage();

		await addTopLevel(page, 'Amb2', 'repository');
		await addItem(page, 'Scoop1');
		await addItem(page, 'Reeves1');

		// Add a slot via the admin form: check both allowed items.
		const slotForm = page.locator('[data-testid="add-slot-form"]');
		await selectByLabel(slotForm.locator('[data-testid="slot-add-location"]'), 'Amb2');
		await slotForm.locator('[data-testid="slot-add-qty"]').fill('1');
		const checkboxes = slotForm.locator('[data-testid="slot-add-allowed"] input[type="checkbox"]');
		const count = await checkboxes.count();
		for (let i = 0; i < count; i++) {
			const label = await checkboxes
				.nth(i)
				.locator('..')
				.innerText();
			if (label.includes('Scoop1') || label.includes('Reeves1')) {
				await checkboxes.nth(i).check();
			}
		}
		await slotForm.locator('button[type="submit"]').click();
		await page.waitForLoadState('networkidle');

		const slotRow = page.locator('[data-testid^="slot-row-"]');
		await expect(slotRow).toHaveCount(1);
		// The allowed-items column lists both items joined by "or".
		await expect(slotRow.first()).toContainText('Scoop1');
		await expect(slotRow.first()).toContainText('Reeves1');

		// Set the current item via the inline dropdown.
		const setForm = slotRow.locator('form[action*="setSlotItem"]');
		const currentSelect = setForm.locator('[data-testid^="slot-set-current-"]');
		// Pick the Scoop1 option by its label.
		const optOptions = await currentSelect.locator('option').allInnerTexts();
		const scooptIdx = optOptions.findIndex((o) => o.includes('Scoop1'));
		if (scooptIdx < 0) throw new Error('Scoop1 option not in current-item dropdown');
		await currentSelect.selectOption({ index: scooptIdx });
		await setForm.locator('button[type="submit"]').click();
		await page.waitForLoadState('networkidle');

		// The "currently" column should now show the item name.
		const currentCell = slotRow.locator('[data-testid^="slot-current-"]');
		await expect(currentCell).toContainText('Scoop1');

		// Delete the slot.
		await slotRow.locator('[data-testid^="slot-delete-"]').locator('button').first().click();
		await page.waitForLoadState('networkidle');
		await expect(page.locator('[data-testid^="slot-row-"]')).toHaveCount(0);

		await context.close();
	});

	test('crew user cannot see admin placeholder/slot forms', async () => {
		const fixture = makeFixture();
		const context = await signupAgency(browser, fixture);
		await seedCrewUser(fixture, 'crew1', 'Crew One');
		await context.close();

		const crew = await loginAs(browser, fixture.code, 'crew1', 'Smoke123!');

		await crew.page.goto('/inventory');
		await crew.page.waitForLoadState('networkidle');

		// The admin-only forms should not be visible.
		await expect(crew.page.locator('[data-testid="add-placeholder-form"]')).not.toBeVisible();
		await expect(crew.page.locator('[data-testid="add-slot-form"]')).not.toBeVisible();

		await crew.context.close();
	});

	test('clone_location copies placeholders and slots', async () => {
		const fixture = makeFixture();
		const context = await signupAgency(browser, fixture);
		const page = await context.newPage();

		await addTopLevel(page, 'AmbSrc', 'repository');
		await addItem(page, 'NRB2');

		// Add a placeholder on AmbSrc.
		const phForm = page.locator('[data-testid="add-placeholder-form"]');
		await selectByLabel(phForm.locator('[data-testid="ph-add-item"]'), 'NRB2');
		await selectByLabel(phForm.locator('[data-testid="ph-add-location"]'), 'AmbSrc');
		await phForm.locator('[data-testid="ph-add-qty"]').fill('4');
		await phForm.locator('button[type="submit"]').click();
		await page.waitForLoadState('networkidle');

		// Add a slot on AmbSrc.
		const slotForm = page.locator('[data-testid="add-slot-form"]');
		await selectByLabel(slotForm.locator('[data-testid="slot-add-location"]'), 'AmbSrc');
		await slotForm.locator('[data-testid="slot-add-qty"]').fill('1');
		const checkboxes = slotForm.locator('[data-testid="slot-add-allowed"] input[type="checkbox"]');
		const count = await checkboxes.count();
		for (let i = 0; i < count; i++) {
			const label = await checkboxes.nth(i).locator('..').innerText();
			if (label.includes('NRB2')) await checkboxes.nth(i).check();
		}
		await slotForm.locator('button[type="submit"]').click();
		await page.waitForLoadState('networkidle');

		// Clone AmbSrc -> AmbSrcCopy via /locations.
		await page.goto('/locations');
		await page.waitForLoadState('networkidle');
		const cloneCard = page
			.locator('[data-testid^="loc-card-"]')
			.filter({ hasText: 'AmbSrc (repository)' });
		const cloneForm = cloneCard.locator('[data-testid^="loc-clone-"]');
		await cloneForm.locator('input[name="newName"]').fill('AmbSrcCopy');
		await cloneForm.locator('button[type="submit"]').click();
		await page.waitForLoadState('networkidle');

		// Go to /inventory and verify the copy has the placeholder + slot.
		await page.goto('/inventory');
		await page.waitForLoadState('networkidle');

		// Both source and copy rows should be visible (no location filter).
		await expect(page.locator('[data-testid^="ph-row-"]')).toHaveCount(2);
		await expect(page.locator('[data-testid^="slot-row-"]')).toHaveCount(2);

		// Filter to the copy only: only 1 of each should remain.
		const locFilter = page.locator('[data-testid="filter-location"]');
		await selectByLabel(locFilter, 'AmbSrcCopy');
		await expect(page.locator('[data-testid^="ph-row-"]')).toHaveCount(1);
		await expect(page.locator('[data-testid^="slot-row-"]')).toHaveCount(1);

		await context.close();
	});
});
