import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('searching the hall of individuals finds a founder and opens the life', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/people');
  await page.getByLabel('Search by name or id').fill('Fadatun');
  // the six regions have identical founders, so every region has a Fadatun (founder 7)
  await expect(page.locator('a.prow', { hasText: 'Fadatun' })).toHaveCount(6);
  const row = page.locator('a.prow', { hasText: 'r1-p0007' });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(/\/people\/experiment\/r1-p0007/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fadatun');
  const facts = page.locator('.bio-facts');
  await expect(facts).toContainText('Descendants');
  await expect(facts).toContainText('38');
  await expect(facts).toContainText('19 alive at the end');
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

test('a life page draws the life among its family and links to a child', async ({ page }) => {
  await page.goto('/people/experiment/r1-p0007');
  const chart = page.getByRole('group', { name: /The life of Fadatun on the century axis, with 0 parents, .+ and 6 children/ });
  await expect(chart).toBeVisible();
  expect(await chart.locator('.lal-mark').count()).toBeGreaterThan(3);
  await chart.locator('.lal-mark').first().focus();
  await expect(page.locator('.lal-reader')).not.toContainText('Hover or tab');
  await chart.getByRole('link', { name: 'child: Moto' }).click();
  await expect(page).toHaveURL(/\/people\/experiment\/r1-p0026/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Moto');
});

test('an unknown person shows a not-found view', async ({ page }) => {
  await page.goto('/people/experiment/r9-p9999');
  await expect(page.locator('main')).toContainText(/not (found|recorded)|no person/i);
});
