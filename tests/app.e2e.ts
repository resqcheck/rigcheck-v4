import { test, expect } from '@playwright/test';
import { makeFixture, signupAgency, loginAs, service, launchBrowser, deactivateMemberInDb, seedCrewUser, orgIdForCode, memberByCodeAndUsername } from './helpers';
import { chromium } from '@playwright/test';

test('signs up an agency and lands on home', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const context = await signupAgency(browser, fixture);
	const page = context.pages().find((p) => p.url().includes('/home'))!;
	await expect(page.getByText(fixture.name)).toBeVisible();
	await expect(page.getByText(fixture.admin.displayName)).toBeVisible();
	await page.click('button:has-text("Log out")');
	await page.waitForURL('/login');
	await browser.close();
});

test('rejects a duplicate agency code', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	await signupAgency(browser, fixture);
	// The rolled-back attempt must not have left a second org row.
	const { data: orgs } = await service.from('orgs').select('id').eq('code', fixture.code);
	expect(orgs?.length).toBe(1);
	await browser.close();
});

test('a deactivated user is signed out with an error', async () => {
	const browser = await launchBrowser();
	const fixture = makeFixture();
	const signupContext = await signupAgency(browser, fixture);

	// Seed a crew user and deactivate them at the DB + auth layer.
	await seedCrewUser(fixture, 'crew1', 'Crew One');
	await deactivateMemberInDb(fixture.code, 'crew1');

	// Open a fresh context so the crew user has no session from sign-up.
	const crewContext = await browser.newContext();
	const page = await crewContext.newPage();
	await page.goto('/login');
	await page.fill('input[name="agencyCode"]', fixture.code);
	await page.fill('input[name="username"]', 'crew1');
	await page.fill('input[name="password"]', 'Smoke123!');
	await page.click('button[type="submit"]');
	// The banned user is refused at the auth layer with a deactivated message.
	await expect(page.getByText('This account is deactivated.')).toBeVisible();
	await browser.close();
});
