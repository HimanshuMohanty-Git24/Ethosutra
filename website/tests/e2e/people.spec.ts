import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('searching the hall of individuals finds Bovi and opens her life', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/people');
  await page.getByLabel('Search by name or id').fill('Bovi');
  // the six regions have identical founders, so every region has a Bovi
  await expect(page.locator('a.prow', { hasText: 'Bovi' })).toHaveCount(6);
  const row = page.locator('a.prow', { hasText: 'r3-p0011' });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(/\/people\/experiment\/r3-p0011/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bovi');
  const facts = page.locator('.bio-facts');
  await expect(facts).toContainText('Descendants');
  await expect(facts).toContainText('237');
  await expect(facts).toContainText('123 alive at the end');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the constellation draws one world and opens a life from the keyboard', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/people?run=neutral');
  const sky = page.getByRole('img', { name: /Constellation of the 984 people of The Neutral World/ });
  await expect(sky).toBeVisible();
  await sky.focus();
  await page.keyboard.press('ArrowRight');
  const tip = page.locator('.cst-tip');
  await expect(tip).toBeVisible();
  await expect(tip).toContainText('Enter opens this life');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/people\/neutral\/r[1-6]-p\d+/);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the butterfly exhibit ends with the recorded counts in both worlds', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  const problems = watchConsole(page);
  await page.goto('/bovi');
  const exp = page.locator('.bf-exp .bf-counts');
  const neu = page.locator('.bf-neu .bf-counts');
  // reduced motion shows the end of year 100 at once
  await expect(page.locator('.bf-year')).toHaveText('End of year 100');
  await expect(exp).toContainText('123');
  await expect(exp).toContainText('237');
  await expect(exp).toContainText('136');
  await expect(neu).toContainText('40');
  await expect(page.locator('.bf-exp .bf-node')).toHaveCount(237);
  await expect(page.locator('.bf-neu .bf-node')).toHaveCount(0);
  // drag the year back to the founding: nobody of her line is born yet
  await page.getByRole('slider', { name: 'Year' }).fill('0');
  await expect(page.locator('.bf-exp .bf-node')).toHaveCount(0);
  await page.getByRole('slider', { name: 'Year' }).fill('100');
  await page.locator('.bf-exp .bf-node').first().focus();
  await expect(page.locator('.bf-tip')).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
  await context.close();
});

test("Bovi's genealogy has a node for each of her 237 descendants", async ({ page }) => {
  await page.goto('/bovi');
  const graph = page.getByRole('group', { name: /Descendants of the founder, 237 people/ });
  await graph.scrollIntoViewIfNeeded();
  await expect(graph).toBeVisible();
  // descendants plus Bovi and her two partners
  expect(await graph.locator('.gen-node').count()).toBeGreaterThanOrEqual(237);
  await graph.getByRole('link', { name: /^Rupi, / }).first().click();
  await expect(page).toHaveURL(/\/people\/experiment\/r3-p\d+/);
});

test('a life page draws the life among its family and links to a child', async ({ page }) => {
  await page.goto('/people/experiment/r3-p0011');
  const chart = page.getByRole('group', { name: /The life of Bovi on the century axis, with 0 parents, 2 partners and 12 children/ });
  await expect(chart).toBeVisible();
  expect(await chart.locator('.lal-mark').count()).toBeGreaterThan(3);
  await chart.locator('.lal-mark').first().focus();
  await expect(page.locator('.lal-reader')).not.toContainText('Hover or tab');
  await chart.getByRole('link', { name: 'child: Nutafu' }).click();
  await expect(page).toHaveURL(/\/people\/experiment\/r3-p0028/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nutafu');
});

test('an unknown person shows a not-found view', async ({ page }) => {
  await page.goto('/people/experiment/r9-p9999');
  await expect(page.locator('main')).toContainText(/not (found|recorded)|no person/i);
});
