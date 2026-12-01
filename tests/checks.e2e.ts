import { test, expect, type Page, type Locator } from '@playwright/test';
import { makeFixture, signupAgency, loginAs, seedCrewUser, launchBrowser } from './helpers';

// ---- /locations helpers (mirrors locations.e2e.ts) ----

async function addLocation(page: Page, opts: { name: string; type: string; parent?: string; sealable?: boolean }) {
	await page.goto('/locations');
	const s = page.locator('section', { has: page.locator('h2', { hasText: 'Add a location' }) });
	await s.locator('input[name="name"]').fill(opts.name);
	await s.locator('select[name="type"]').selectOption({ label: opts.type });
	if (opts.parent) {
		const select = s.locator('select[name="parentId"]');
		const options = await select.locator('option').allInnerTexts();
		const idx = options.findIndex((o) => o.includes(opts.parent!));
		expect(idx).toBeGreaterThanOrEqual(0);
		await select.selectOption({ index: idx });
	}
	if (opts.sealable) await s.locator('input[name="sealable"]').check();
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

// ---- /inventory helpers for slots and placeholders ----

const slotForm = (page: Page) => page.locator('[data-testid="add-slot-form"]');
const phForm = (page: Page) => page.locator('[data-testid="add-placeholder-form"]');

async function selectByLabel(select: Locator, labelPart: string) {
	const options = await select.locator('option').allInnerTexts();
	const idx = options.findIndex((o) => o.includes(labelPart));
	if (idx < 0) throw new Error(`option containing "${labelPart}" not found; got: ${options.join(', ')}`);
	await select.selectOption({ index: idx });
}

// Check the first matching item in the slot's allowed-items checkboxes.
async function checkSlotAllowedItem(page: Page, itemName: string) {
	const f = slotForm(page);
	const checkboxes = f.locator('[data-testid="slot-add-allowed"] input[type="checkbox"]');
	const count = await checkboxes.count();
	for (let i = 0; i < count; i++) {
		const label = await checkboxes.nth(i).locator('..').innerText();
		if (label.includes(itemName)) {
			await checkboxes.nth(i).check();
			return;
		}
	}
	throw new Error(`allowed-item checkbox for ${itemName} not found`);
}

async function addPlaceholder(page: Page, itemName: string, locationLabel: string, qty: number) {
	await page.goto('/inventory');
	await page.waitForLoadState('networkidle');
	const f = phForm(page);
	await selectByLabel(f.locator('[data-testid="ph-add-item"]'), itemName);
	await selectByLabel(f.locator('[data-testid="ph-add-location"]'), locationLabel);
	await f.locator('[data-testid="ph-add-qty"]').fill(String(qty));
	await f.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

async function addSlot(page: Page, locationLabel: string, qty: number, allowedItems: string[]) {
	await page.goto('/inventory');
	await page.waitForLoadState('networkidle');
	const f = slotForm(page);
	await selectByLabel(f.locator('[data-testid="slot-add-location"]'), locationLabel);
	await f.locator('[data-testid="slot-add-qty"]').fill(String(qty));
	for (const item of allowedItems) await checkSlotAllowedItem(page, item);
	await f.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

// ---- /checks helpers ----

const createSection = (page: Page) =>
	page.locator('section', { has: page.locator('h2', { hasText: 'New check template' }) });

async function createTemplate(page: Page, name: string, targetLabel: string, role: string) {
	const s = createSection(page);
	await s.locator('input[name="name"]').fill(name);
	await s.locator('select[name="assignedRole"]').selectOption(role);
	await selectByLabel(s.locator('select[name="targetLocationId"]'), targetLabel);
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

function templateCard(page: Page, name: string) {
	return page.locator(`[data-testid="template-card-${name}"]`);
}

async function addField(page: Page, tplName: string, label: string, type: string, options?: string) {
	const card = templateCard(page, tplName);
	const form = card.locator('[data-testid="add-field-form"]');
	await form.locator('input[name="fieldLabel"]').fill(label);
	await form.locator('select[name="fieldType"]').selectOption(type);
	if (options) await form.locator('input[name="fieldOptions"]').fill(options);
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

async function addSection(page: Page, tplName: string, sublocationLabel: string) {
	const card = templateCard(page, tplName);
	const form = card.locator('[data-testid="add-section-form"]');
	await selectByLabel(form.locator('select[name="sublocationId"]'), sublocationLabel);
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

// The per-section add-line form, located inside the section card whose
// header names the sublocation.
async function sectionLineForm(page: Page, tplName: string, sectionLabel: string) {
	const card = templateCard(page, tplName);
	const sectionCard = card.locator('[data-testid^="check-section-"]').filter({ hasText: sectionLabel });
	expect(await sectionCard.count()).toBe(1);
	const formId = await sectionCard.locator('[data-testid^="add-line-form-"]').first().getAttribute('data-testid');
	return sectionCard.locator(`[data-testid="${formId}"]`);
}

async function addLine(
	page: Page,
	tplName: string,
	sectionLabel: string,
	line: { label: string; type: string; amber?: number; red?: number }
) {
	const form = await sectionLineForm(page, tplName, sectionLabel);
	await form.locator('input[name="lineLabel"]').fill(line.label);
	await form.locator('select[name="lineType"]').selectOption(line.type);
	if (line.amber !== undefined) await form.locator('input[name="amberBelow"]').fill(String(line.amber));
	if (line.red !== undefined) await form.locator('input[name="redBelow"]').fill(String(line.red));
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

// Click "save" on one specific suggested line of a section. The
// suggestions live in a collapsed <details>; open it first so the
// button is rendered and the form POST can fire.
async function saveSuggestion(page: Page, tplName: string, sectionLabel: string, lineText: string) {
	const card = templateCard(page, tplName);
	const sectionCard = card.locator('[data-testid^="check-section-"]').filter({ hasText: sectionLabel });
	const sugg = sectionCard.locator('[data-testid^="section-suggestions-"]').first();
	// Expand the <details> so its contents are in the DOM.
	await sugg.locator('summary').click();
	const row = sugg.locator('li').filter({ hasText: lineText });
	expect(await row.count()).toBe(1);
	await row.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

test.describe('slice 06 check builder', () => {
	let browser: Awaited<ReturnType<typeof launchBrowser>>;

	test.beforeAll(async () => {
		browser = await launchBrowser();
	});

	test.afterAll(async () => {
		await browser.close();
	});

	test('admin builds a full template end to end: target, fields, two sections, one line of each type incl. thresholds and a seal line', async () => {
		const fixture = makeFixture();
		const context = await signupAgency(browser, fixture);
		const page = context.pages().find((p) => p.url().includes('/home'))!;

		// Location tree: Ambulance 1A (vehicle) with two compartments,
		// a sealable insert under one of them.
		await addLocation(page, { name: 'Ambulance 1A', type: 'vehicle' });
		await addLocation(page, { name: 'MedBay', type: 'compartment', parent: 'Ambulance 1A' });
		await addLocation(page, { name: 'SupplyBay', type: 'compartment', parent: 'Ambulance 1A' });
		await addLocation(page, { name: 'MedInsert', type: 'insert', parent: 'MedBay', sealable: true });

		// Items to back the placeholder and the slot.
		await page.goto('/items');
		const addItemForm = page.locator('section', { has: page.locator('h2', { hasText: 'Add an item' }) });
		for (const itemName of ['NRB', 'Scoop', 'Reeves']) {
			await addItemForm.locator('input[name="name"]').fill(itemName);
			await addItemForm.locator('button[type="submit"]').click();
			await page.waitForLoadState('networkidle');
		}

		// A placeholder in MedBay (pre-filled present-line source).
		await addPlaceholder(page, 'NRB', 'MedBay', 6);
		// A slot in SupplyBay (pre-filled slot-line source).
		await addSlot(page, 'SupplyBay', 1, ['Scoop', 'Reeves']);

		// --- Build the template on /checks ---
		await page.goto('/checks');
		await createTemplate(page, 'Ambulance 1A daily', 'Ambulance 1A', 'Crew');
		const card = templateCard(page, 'Ambulance 1A daily');
		await expect(card).toContainText('targets Ambulance 1A');
		await expect(card).toContainText('· crew');

		// Crew & shift fields, including a pick-list with options.
		await addField(page, 'Ambulance 1A daily', 'Crew', 'text');
		await addField(page, 'Ambulance 1A daily', 'Odometer', 'number');
		await addField(page, 'Ambulance 1A daily', 'Radios work', 'yes_no');
		await addField(page, 'Ambulance 1A daily', 'Gas meter', 'pick_list', 'OK\nLOW');
		await expect(card.locator('[data-testid="check-field-Crew"]')).toContainText('text');
		await expect(card.locator('[data-testid="check-field-Gas meter"]')).toContainText('pick_list');

		// Two sections, one per sublocation.
		await addSection(page, 'Ambulance 1A daily', 'MedBay');
		await addSection(page, 'Ambulance 1A daily', 'SupplyBay');
		const sectionNames = card.locator('[data-testid^="check-section-"] > div span.font-medium');
		await expect(sectionNames.filter({ hasText: 'MedBay' })).toHaveCount(1);
		await expect(sectionNames.filter({ hasText: 'SupplyBay' })).toHaveCount(1);

		// Pre-fill: save the suggested lines from the sublocations.
		await saveSuggestion(page, 'Ambulance 1A daily', 'MedBay', 'NRB (6 expected)');
		await saveSuggestion(page, 'Ambulance 1A daily', 'SupplyBay', 'in slot');

		// The sealable insert pre-fills a seal suggestion in MedBay.
		await saveSuggestion(page, 'Ambulance 1A daily', 'MedBay', 'MedInsert');

		// One line of each remaining type, incl. number thresholds
		await addLine(page, 'Ambulance 1A daily', 'MedBay', { label: 'Backboard', type: 'present' });
		await addLine(page, 'Ambulance 1A daily', 'MedBay', { label: 'O2 pressure', type: 'number', amber: 1250, red: 1000 });
		await addLine(page, 'Ambulance 1A daily', 'MedBay', { label: 'Check contents after broken seal', type: 'verify_contents' });

		// All five line types exist (slot and seal came from pre-fill).
		for (const t of ['present', 'slot', 'number', 'seal', 'verify_contents']) {
			expect(await card.locator("[data-testid^=\"check-line-\"] span.rounded").filter({ hasText: t }).count()).toBeGreaterThanOrEqual(1);
		}

		// The whole template survives a fresh sign-in (persisted in the DB).
		await context.close();
		const { page: page2 } = await loginAs(browser, fixture.code, fixture.admin.username, fixture.admin.password);
		await page2.goto('/checks');
		const card2 = templateCard(page2, 'Ambulance 1A daily');
		await expect(card2).toContainText('NRB (6 expected)');
		await expect(card2).toContainText('amber < 1250 · red < 1000');
		await expect(card2).toContainText('seal: MedInsert');

	});

	test('a crew member can view the template but has no edit controls; direct writes are refused', async () => {
		const fixture = makeFixture();
		const adminContext = await signupAgency(browser, fixture);
		const adminPage = adminContext.pages().find((p) => p.url().includes('/home'))!;

		// Admin builds a small template.
		await addLocation(adminPage, { name: 'Ambulance 1B', type: 'vehicle' });
		await adminPage.goto('/checks');
		await createTemplate(adminPage, 'Amb1B daily', 'Ambulance 1B', 'Crew');
		await addField(adminPage, 'Amb1B daily', 'Crew', 'text');
		const tplId = await templateCard(adminPage, 'Amb1B daily')
			.locator('input[name="templateId"]')
			.first()
			.inputValue();
		await adminContext.close();

		// Crew member signs in.
		await seedCrewUser(fixture, 'medic', 'Medic');
		const { page } = await loginAs(browser, fixture.code, 'medic', 'Smoke123!');
		await page.waitForURL('/home');
		await page.goto('/checks');

		// The template and its details are visible to a plain member.
		const card = templateCard(page, 'Amb1B daily');
		await expect(card).toContainText('targets Ambulance 1B');
		await expect(card.locator('[data-testid="check-field-Crew"]')).toContainText('text');

		// No admin controls at all: no create box, no add/remove forms.
		await expect(createSection(page)).toHaveCount(0);
		await expect(card.locator('[data-testid="add-field-form"]')).toHaveCount(0);
		await expect(card.locator('[data-testid="add-section-form"]')).toHaveCount(0);
		await expect(card.locator('[data-testid^="add-line-form-"]')).toHaveCount(0);
		await expect(card.locator('button[data-testid="delete-template-Amb1B daily"]')).toHaveCount(0);

		// Even a direct POST to a write action is refused server-side:
		// the gate redirects, nothing is written.
		const response = await page.request.post('/checks?/addField', {
			formData: { templateId: tplId, fieldLabel: 'Hacked', fieldType: 'text' },
			redirect: 'manual'
		});
		expect(response.status()).toBeGreaterThanOrEqual(300);
		expect(response.status()).toBeLessThan(500);

		await page.reload();
		await expect(card.locator('[data-testid="check-field-Hacked"]')).toHaveCount(0);

	});
});
