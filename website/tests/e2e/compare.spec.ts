import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('universes: presets and swap keep the pair in the URL', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/universes');
  const presets = page.getByRole('group', { name: 'Suggested comparisons' });
  await presets.getByRole('button', { name: /Local twin vs local neutral/ }).click();
  await expect(page).toHaveURL(/a=local-twin/);
  await expect(page).toHaveURL(/b=local-neutral/);
  await page.getByRole('button', { name: 'Swap worlds A and B' }).click();
  await expect(page).toHaveURL(/a=local-neutral/);
  await page.getByRole('slider', { name: 'Year' }).fill('60');
  await expect(page.locator('main')).toContainText(/2,276/);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('universes: a deep link opens the contact branch comparison', async ({ page }) => {
  await page.goto('/universes?a=experiment&b=contact');
  await expect(page.locator('main')).toContainText(/exploratory/i);
  await expect(page.locator('main')).toContainText(/year 60/i);
});

test('a people page shows its curriculum and end population', async ({ page }) => {
  await page.goto('/civilizations/control');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('main')).toContainText('136');
  await page.goto('/civilizations/nonexistent');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('No such people');
});

test('universes: one clock drives both worlds and steps by year', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/universes');
  const year = page.getByRole('slider', { name: 'Year' });
  // the stage plays itself once when it comes into view; moving the clock stops that and keeps the visitor's year
  await year.fill('59');
  const stage = page.locator('.theatre');
  await expect(stage).toContainText('born in year 59');
  await page.getByRole('button', { name: 'Next year' }).first().click();
  await expect(year).toHaveValue('60');
  await expect(stage).toContainText('born in year 60');
  await expect(page.getByRole('button', { name: /Play the century|Pause the century/ }).first()).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('six peoples: six lands on one century clock', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/civilizations');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Six peoples');
  await expect(page.locator('.land-card')).toHaveCount(6);
  const year = page.getByRole('slider', { name: 'Year of the century' });
  await year.fill('99');
  await page.getByRole('button', { name: 'Next year' }).click();
  await expect(year).toHaveValue('100');
  // end of year 100, region r3 of run 002 (end.population)
  await expect(page.locator('.land-card').nth(2)).toContainText('136');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('a people page reads its century to the end', async ({ page }) => {
  await page.goto('/civilizations/control');
  await page.getByRole('slider', { name: 'Year of the century' }).fill('99');
  await page.getByRole('button', { name: 'Next year' }).click();
  // region r3 of run 002: 321 births and 205 deaths over years 1-100 (annual.births, annual.deaths)
  const now = page.locator('.cs-now');
  await expect(now).toContainText('born, years 1–100');
  await expect(now).toContainText('321');
  await expect(now).toContainText('205');
  for (const id of ['reading-title', 'pop-title', 'life-title', 'stories-title']) await expect(page.locator(`#${id}`)).toHaveCount(1);
});
