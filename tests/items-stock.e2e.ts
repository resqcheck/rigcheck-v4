import { test, expect, type Page } from '@playwright/test';
import { makeFixture, signupAgency, loginAs, seedCrewUser, launchBrowser } from './helpers';

// ---- /items helpers ----

const addItemSection = (page: Page) =>
	page.locator('section', { has: page.locator('h2', { hasText: 'Add an item' }) });

const catalogSection = (page: Page) =>
	page.locator('section', { has: page.locator('h2', { hasText: 'Catalog' }) });

async function addItem(
	page: Page,
	name: string,
	opts: { serialized?: boolean; serialNumber?: string; tracksExpiration?: boolean; tracksLot?: boolean } = {}
) {
	const s = addItemSection(page);
	await s.locator('input[name="name"]').fill(name);
	if (opts.serialized) await s.locator('[data-testid="add-serialized-toggle"]').check();
	if (opts.serialNumber) await s.locator('input[name="serialNumber"]').fill(opts.serialNumber);
	if (opts.tracksExpiration) await s.locator('input[name="tracksExpiration"]').check();
	if (opts.tracksLot) await s.locator('input[name="tracksLot"]').check();
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

// ---- /inventory helpers ----

const stockSection = (page: Page) =>
	page.locator('section', { has: page.locator('h2', { hasText: 'Stock' }) });
const addStockSection = (page: Page) =>
	page.locator('section', { has: page.locator('h2', { hasText: 'Add stock' }) });

async function addTopLevel(page: Page, name: string, type: string) {
	await page.goto('/locations');
	const s = page.locator('section', { has: page.locator('h2', { hasText: 'Add a location' }) });
	await s.locator('input[name="name"]').fill(name);
	await s.locator('select[name="type"]').selectOption({ label: type });
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
	await page.goto('/inventory');
}

async function addStockToLocation(
	page: Page,
	itemName: string,
	locationLabel: string,
	quantity: number,
	opts: { lot?: string; expiration?: string } = {}
) {
	const s = addStockSection(page);
	const itemSelect = s.locator('[data-testid="add-item"]');
	const itemOptions = await itemSelect.locator('option').allInnerTexts();
	const itemIdx = itemOptions.findIndex((o) => o.includes(itemName));
	expect(itemIdx).toBeGreaterThanOrEqual(0);
	await itemSelect.selectOption({ index: itemIdx });
	const locSelect = s.locator('[data-testid="add-location"]');
	const options = await locSelect.locator('option').allInnerTexts();
	const idx = options.findIndex((o) => o.includes(locationLabel));
	expect(idx).toBeGreaterThanOrEqual(0);
	await locSelect.selectOption({ index: idx });
	if (opts.lot) await s.locator('[data-testid="add-lot"]').fill(opts.lot);
	if (opts.expiration) await s.locator('[data-testid="add-expiration"]').fill(opts.expiration);
	await s.locator('[data-testid="add-qty"]').fill(String(quantity));
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

// =========================================================================
// 1. Items CRUD
// =========================================================================

test('admin adds items with per-item settings; duplicate names and serial requirements are enforced', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await page.goto('/items');

	await addItem(page, 'Epinephrine 1 mg');
	await expect(catalogSection(page)).toContainText('Epinephrine 1 mg');

	await addItem(page, 'Stair chair 1', { serialized: true, serialNumber: 'SC-001' });
	await expect(catalogSection(page)).toContainText('Stair chair 1');
	await expect(catalogSection(page)).toContainText('SC-001');

	// Duplicate item name is refused.
	await addItem(page, 'Epinephrine 1 mg');
	await expect(page.locator('div.border-red-200').filter({ hasText: 'already in the catalog' })).toHaveCount(1);

	// Serialized item without a serial number is refused.
	await addItem(page, 'Stretcher 9', { serialized: true });
	await expect(page.locator('div.border-red-200').filter({ hasText: 'serial number' })).toHaveCount(1);

	await browser.close();
});

test('a crew user cannot open the items page', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	await signupAgency(browser, fixture);
	await seedCrewUser(fixture, 'medic', 'Medic');
	const { page } = await loginAs(browser, fixture.code, 'medic', 'Smoke123!');
	await page.waitForURL('/home');

	await page.goto('/items');
	await page.waitForURL('/home');
	await expect(page.locator('h1', { hasText: 'Items' })).toHaveCount(0);

	await browser.close();
});

// =========================================================================
// 2. Stock add / move / remove + inventory page (epi routine)
// =========================================================================

function qtyCellFor(page: Page, lot: string, locationLabel: string) {
	// Target only the stock row (not its sibling actions row) by
	// filtering on the <tr> whose data-testid starts with inv-row-.
	return page
		.locator('tr[data-testid^="inv-row-"]')
		.filter({ hasText: lot })
		.filter({ hasText: locationLabel })
		.locator('td')
		.nth(5)
		.textContent();
}

test('epi routine: receive 30, remove 2 expired, move 2 — quantities track on hand', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;

	await addTopLevel(page, 'Main repository', 'repository');
	await addTopLevel(page, 'Ambulance 1A', 'vehicle');

	await page.goto('/items');
	await addItem(page, 'Epinephrine 1 mg', { tracksExpiration: true, tracksLot: true });
	await page.goto('/inventory');

	// Receive 30 vials into the main repository.
	await addStockToLocation(page, 'Epinephrine 1 mg', 'Main repository', 30, {
		lot: 'LOT-EP-1',
		expiration: '2027-06-01'
	});
	expect(await qtyCellFor(page, 'LOT-EP-1', 'Main repository')).toContain('30');

	// Seed 2 expired vials at Ambulance 1A, then remove them (reason: expired).
	await addStockToLocation(page, 'Epinephrine 1 mg', 'Ambulance 1A', 2, {
		lot: 'LOT-EP-OLD',
		expiration: '2020-01-01'
	});
	expect(await qtyCellFor(page, 'LOT-EP-OLD', 'Ambulance 1A')).toContain('2');

	const removeForm = page
		.locator('form[action*="remove"]')
		.filter({ has: page.locator('input[name="lot"][value="LOT-EP-OLD"]') });
	await removeForm.locator('select[name="reason"]').selectOption('expired');
	await removeForm.locator('input[name="quantity"]').first().fill('2');
	await removeForm.locator('button[type="submit"]').first().click();
	await page.waitForLoadState('networkidle');

	// The expired lot is gone from the list (row deleted at zero on hand).
	await expect(
		page.locator('[data-testid^="inv-row-"]').filter({ hasText: 'LOT-EP-OLD' })
	).toHaveCount(0);

	// Move 2 from the main repository to Ambulance 1A (lot travels with it).
	const moveForm = page
		.locator('form[action*="move"]')
		.filter({ has: page.locator('input[name="lot"][value="LOT-EP-1"]') });
	const moveToOpts = await moveForm.locator('[data-testid^="inv-move-to-"]').locator('option').allInnerTexts();
	await moveForm.locator('[data-testid^="inv-move-to-"]').selectOption({ index: moveToOpts.findIndex((o) => o.includes('Ambulance 1A')) });
	await moveForm.locator('input[name="quantity"]').first().fill('2');
	await moveForm.locator('button[type="submit"]').first().click();
	await page.waitForLoadState('networkidle');

	// Repository ends at 28, ambulance holds 2 of the new lot.
	expect(await qtyCellFor(page, 'LOT-EP-1', 'Main repository')).toContain('28');
	expect(await qtyCellFor(page, 'LOT-EP-1', 'Ambulance 1A')).toContain('2');

	await browser.close();
});

// =========================================================================
// 3. Inventory filters + colors + movement history
// =========================================================================

test('inventory filters by location and item; expired rows red, expiring-soon rows amber; history expands', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;

	await addTopLevel(page, 'Main repository', 'repository');
	await addTopLevel(page, 'Ambulance 1A', 'vehicle');

	await page.goto('/items');
	await addItem(page, 'Epinephrine 1 mg', { tracksExpiration: true, tracksLot: true });
	await addItem(page, 'NRB', { tracksExpiration: true, tracksLot: true });
	await page.goto('/inventory');

	// Expired lot at the main repository -> red row.
	await addStockToLocation(page, 'Epinephrine 1 mg', 'Main repository', 10, {
		lot: 'EP-OLD',
		expiration: '2020-01-01'
	});
	// Expiring within 30 days -> amber row.
	const tenDays = new Date();
	tenDays.setDate(tenDays.getDate() + 10);
	const tenDaysIso = tenDays.toISOString().slice(0, 10);
	await addStockToLocation(page, 'NRB', 'Main repository', 5, {
		lot: 'NRB-1',
		expiration: tenDaysIso
	});

	const redRow = page.locator('[data-testid^="inv-row-"]').filter({ hasText: 'EP-OLD' });
	await expect(redRow).toHaveClass(/bg-red-50/);
	const amberRow = page.locator('[data-testid^="inv-row-"]').filter({ hasText: 'NRB-1' });
	await expect(amberRow).toHaveClass(/bg-amber-50/);

	// Location filter (includes beneath): Ambulance 1A has no stock.
	const locFilter = page.locator('[data-testid="filter-location"]');
	const locOptions = await locFilter.locator('option').allInnerTexts();
	await locFilter.selectOption({ index: locOptions.findIndex((o) => o.includes('Ambulance 1A')) });
	await expect(page.locator('[data-testid^="inv-row-"]')).toHaveCount(0);
	await locFilter.selectOption({ index: 0 });

	// Item filter: only the epi row remains.
	const itemFilter = page.locator('[data-testid="filter-item"]');
	const itemFilterOpts = await itemFilter.locator('option').allInnerTexts();
	await itemFilter.selectOption({ index: itemFilterOpts.findIndex((o) => o.includes('Epinephrine 1 mg')) });
	const visibleRows = page.locator('[data-testid^="inv-row-"]');
	expect(await visibleRows.count()).toBe(1);
	await expect(visibleRows.first()).toContainText('Epinephrine 1 mg');
	await itemFilter.selectOption({ index: 0 });

	// Movement history for the epi row.
	const epiRow = page.locator('[data-testid^="inv-row-"]').filter({ hasText: 'EP-OLD' });
	const stockId = (await epiRow.getAttribute('data-testid'))!.replace('inv-row-', '');
	await page.locator(`[data-testid="inv-history-${stockId}"]`).click();
	const panel = page.locator(`[data-testid="inv-history-panel-${stockId}"]`);
	await expect(panel).toContainText('add');
	await expect(panel).toContainText('×10');

	await browser.close();
});

test('a crew user can read the inventory but has no stock forms', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	await signupAgency(browser, fixture);
	await seedCrewUser(fixture, 'medic', 'Medic');

	const { page } = await loginAs(browser, fixture.code, 'medic', 'Smoke123!');
	await page.waitForURL('/home');
	await page.goto('/inventory');

	await expect(page.locator('h1', { hasText: 'Inventory' })).toBeVisible();
	await expect(page.locator('section h2', { hasText: 'Add stock' })).toHaveCount(0);
	await expect(page.locator('form[action*="move"]')).toHaveCount(0);
	await expect(page.locator('form[action*="remove"]')).toHaveCount(0);

	// A direct POST to the add action is refused (3xx redirect, no write).
	const response = await page.request.post('/inventory?/add', {
		formData: { itemId: 'x', locationId: 'y', quantity: '1' },
		redirect: 'manual'
	});
	expect(response.status()).toBeGreaterThanOrEqual(300);
	expect(response.status()).toBeLessThan(500);

	await browser.close();
});
