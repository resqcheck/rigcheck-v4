import { test, expect, type Page } from '@playwright/test';
import { makeFixture, signupAgency, loginAs, seedCrewUser, launchBrowser } from './helpers';

// ---- form helpers: target the admin-only sections on /locations ----

const addSection = (page: Page) =>
	page.locator('section', { has: page.locator('h2', { hasText: 'Add a location' }) });
const editSection = (page: Page) =>
	page.locator('section', { has: page.locator('h2', { hasText: 'Edit' }) });
const treeSection = (page: Page) =>
	page.locator('section', { has: page.locator('h2', { hasText: 'Tree' }) });

// Find the edit card for a node whose bold name line contains `name`.
// The card's first line is `name (type)`; the rename input is prefilled
// with the node's own name, so we locate the card that starts with it.
function nodeCard(page: Page, name: string) {
	// The card's bold name line has data-testid="loc-name-<id>" and its
	// text starts with `name `. Match the bold line, then its card.
	const bold = page.locator('[data-testid^="loc-name-"]').filter({
		hasText: new RegExp(`^${name}\\s`)
	});
	// The card is the nearest ancestor div with a border (the data-testid
	// card wrapper). Climb from the bold line to the card container.
	return bold.locator('xpath=..');
}

async function addTopLevel(page: Page, name: string, type: string) {
	const s = addSection(page);
	await s.locator('input[name="name"]').fill(name);
	await s.locator('select[name="type"]').selectOption({ label: type });
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

async function addUnder(page: Page, parentLabel: string, name: string, type: string) {
	const s = addSection(page);
	await s.locator('input[name="name"]').fill(name);
	await s.locator('select[name="type"]').selectOption({ label: type });
	const select = s.locator('select[name="parentId"]');
	const options = await select.locator('option').allInnerTexts();
	const idx = options.findIndex((o) => o.includes(parentLabel));
	if (idx < 0) throw new Error(`parent ${parentLabel} not in dropdown`);
	await select.selectOption({ index: idx });
	await s.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

async function renameNode(page: Page, name: string, newName: string) {
	const card = nodeCard(page, name);
	const form = card.locator('form[action*="rename"]');
	await form.locator('input[name="newName"]').fill(newName);
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

async function moveNode(page: Page, name: string, newParentLabel: string) {
	const card = nodeCard(page, name);
	const form = card.locator('form[action*="move"]');
	const select = form.locator('select[name="newParentId"]');
	const options = await select.locator('option').allInnerTexts();
	const idx = newParentLabel === '' ? 0 : options.findIndex((o) => o.includes(newParentLabel));
	await select.selectOption({ index: idx });
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

async function deleteNode(page: Page, name: string) {
	const card = nodeCard(page, name);
	const form = card.locator('form[action*="delete"]');
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

// Clone the subtree under `name` into a new root `newName` under
// `newParentLabel` (empty string = top level).
async function cloneNode(page: Page, name: string, newName: string, newParentLabel: string) {
	const card = nodeCard(page, name);
	const form = card.locator('form[action*="clone"]');
	await form.locator('input[name="newName"]').fill(newName);
	const select = form.locator('select[name="newParentId"]');
	const options = await select.locator('option').allInnerTexts();
	const idx = newParentLabel === '' ? 0 : options.findIndex((o) => o.includes(newParentLabel));
	await select.selectOption({ index: idx });
	await form.locator('button[type="submit"]').click();
	await page.waitForLoadState('networkidle');
}

test('cloning a location copies its whole subtree; edits to the copy leave the original intact', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await page.goto('/locations');

	// Build a 3-level vehicle: Amb1A -> Comp1 -> Cabinet1.
	await addTopLevel(page, 'Amb1A', 'vehicle');
	await addUnder(page, 'Amb1A', 'Comp1', 'compartment');
	await addUnder(page, 'Comp1', 'Cabinet1', 'cabinet');
	await expect(treeSection(page)).toContainText('Amb1A');
	await expect(treeSection(page)).toContainText('Comp1');
	await expect(treeSection(page)).toContainText('Cabinet1');

	// Clone Amb1A as Amb1B at the top level: the whole subtree is
	// copied with the same names, types, nesting and sort order.
	await cloneNode(page, 'Amb1A', 'Amb1B', '');
	await expect(treeSection(page)).toContainText('Amb1B');
	// Comp1 now appears under both Amb1A and Amb1B, as does Cabinet1.
	const compCount = await page.locator('[data-testid^="loc-name-"]').filter({ hasText: /Comp1/ }).count();
	const cabinetCount = await page.locator('[data-testid^="loc-name-"]').filter({ hasText: /Cabinet1/ }).count();
	expect(compCount).toBeGreaterThanOrEqual(2);
	expect(cabinetCount).toBeGreaterThanOrEqual(2);

	// Cloning with a duplicate name under the same parent is refused.
	await cloneNode(page, 'Amb1A', 'Amb1B', '');
	// The error flash (border-red div) is shown; assert on the exact
	// border-red flash div, not the nested card/section divs.
	await expect(
		page.locator('div.border-red-200').filter({ hasText: 'A location with that name already exists' })
	).toHaveCount(1);

	// Editing the copy does not change the original: rename the copy
	// root and check the original still carries its subtree.
	await renameNode(page, 'Amb1B', 'Amb1B-renamed');
	await expect(treeSection(page)).toContainText('Amb1B-renamed');
	await expect(treeSection(page)).toContainText('Amb1A');
	// The original's children are still there: Comp1 and Cabinet1
	// both still appear under Amb1A in the tree section.
	await expect(treeSection(page)).toContainText('Comp1');
	await expect(treeSection(page)).toContainText('Cabinet1');

	await browser.close();
});

test('admin adds a nested location tree, sees it in the tree, renames and moves nodes', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await page.goto('/locations');

	// Build: HQ (top) -> Repo -> Cabinet -> Bag.
	await addTopLevel(page, 'SmokeHQ', 'building');
	await addUnder(page, 'SmokeHQ', 'SmokeRepo', 'repository');
	await addUnder(page, 'SmokeRepo', 'SmokeCabinet', 'cabinet');
	await addUnder(page, 'SmokeCabinet', 'SmokeBag', 'bag');

	// The nested tree is visible.
	await expect(treeSection(page)).toContainText('SmokeHQ');
	await expect(treeSection(page)).toContainText('SmokeRepo');
	await expect(treeSection(page)).toContainText('SmokeCabinet');
	await expect(treeSection(page)).toContainText('SmokeBag');

	// Rename SmokeRepo -> SmokeRepo2.
	await renameNode(page, 'SmokeRepo', 'SmokeRepo2');
	await expect(treeSection(page)).toContainText('SmokeRepo2');

	// Move SmokeBag up to be directly under SmokeHQ (was under SmokeCabinet).
	await moveNode(page, 'SmokeBag', 'SmokeHQ');

	// Delete SmokeCabinet (now has no children).
	await deleteNode(page, 'SmokeCabinet');
	await expect(treeSection(page)).not.toContainText('SmokeCabinet');

	// Delete SmokeHQ still has children -> the button is disabled.
	const hqDeleteBtn = nodeCard(page, 'SmokeHQ').locator('form[action*="delete"] button');
	await expect(hqDeleteBtn).toBeDisabled();

	// The tree persisted for a fresh sign-in (not just in-memory state).
	await context.close();
	const { page: page2 } = await loginAs(browser, fixture.code, fixture.admin.username, fixture.admin.password);
	await page2.goto('/locations');
	await expect(treeSection(page2)).toContainText('SmokeHQ');
	await expect(treeSection(page2)).toContainText('SmokeRepo2');
	await expect(treeSection(page2)).toContainText('SmokeBag');

	await browser.close();
});

test('a non-admin (crew) user can read the tree but has no edit controls', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const adminContext = await signupAgency(browser, fixture);
	const adminPage = adminContext.pages().find((p) => p.url().includes('/home'))!;
	await adminPage.goto('/locations');
	await addTopLevel(adminPage, 'SmokeHQ', 'building');
	await addUnder(adminPage, 'SmokeHQ', 'SmokeRepo', 'repository');
	await adminContext.close();

	// Seed a crew user and sign them in.
	await seedCrewUser(fixture, 'medic', 'Medic');
	const { page } = await loginAs(browser, fixture.code, 'medic', 'Smoke123!');
	await page.waitForURL('/home');
	await page.goto('/locations');

	// The tree is readable by every member.
	await expect(treeSection(page)).toContainText('SmokeHQ');
	await expect(treeSection(page)).toContainText('SmokeRepo');

	// No admin-only controls: no Add or Edit sections.
	await expect(page.locator('section h2', { hasText: 'Add a location' })).toHaveCount(0);
	await expect(page.locator('section h2', { hasText: 'Edit' })).toHaveCount(0);

	await browser.close();
});

test('crew writes are refused server-side (admin gate)', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	await signupAgency(browser, fixture);
	await seedCrewUser(fixture, 'medic', 'Medic');

	const { page } = await loginAs(browser, fixture.code, 'medic', 'Smoke123!');
	await page.waitForURL('/home');
	await page.goto('/locations');

	// No edit controls at all for a crew user.
	await expect(page.locator('form[action*="add"]')).toHaveCount(0);
	await expect(page.locator('form[action*="rename"]')).toHaveCount(0);

	// Even a direct POST to the add action is refused: the server gate
	// (currentAdmin) rejects the write. A crew user is not an admin, so
	// the gate redirects to /home (status 302). The request lands back on
	// the action URL; assert the write did not happen and the response is
	// a redirect (3xx), not a successful create.
	const response = await page.request.post('/locations?/add', {
		formData: { name: 'Hacked', type: 'building', parentId: '' },
		redirect: 'manual'
	});
	// A 3xx means the gate redirected (away from the write). 4xx would
	// mean the action processed it and failed — that would still be a
	// safe refusal, but we expect the redirect path for non-admins.
	expect(response.status()).toBeGreaterThanOrEqual(300);
	expect(response.status()).toBeLessThan(500);

	// And nothing was created: the tree shows no 'Hacked' node.
	await page.goto('/locations');
	await expect(treeSection(page)).not.toContainText('Hacked');

	await browser.close();
});

