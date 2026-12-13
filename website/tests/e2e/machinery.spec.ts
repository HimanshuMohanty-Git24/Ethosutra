import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('the architecture opens on the machine, with Laya marked as a shadow', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/architecture');
  const hero = page.locator('.mx-hero');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Law below');
  await expect(hero).toContainText('SHADOW, NOT AUTHORITATIVE');
  await expect(hero).toContainText('0 authoritative decisions');
  for (const id of ['map', 'situation', 'levels', 'record']) await expect(page.locator(`#${id}`)).toHaveCount(1);
  await expect(page.getByRole('link', { name: /voices/i }).first()).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the century clock can be set by hand and pauses the playback', async ({ page }) => {
  await page.goto('/architecture');
  const slider = page.getByLabel('Century year');
  await slider.fill('60');
  await expect(page.locator('.mx-year .numeral')).toHaveText('60');
  await expect(page.getByRole('button', { name: /Play the century/ })).toBeVisible();
});

test('decision provenance steps through recorded replies, and local worlds have none', async ({ page }) => {
  await page.goto('/architecture');
  const counter = page.locator('.prov-count');
  await counter.scrollIntoViewIfNeeded();
  await expect(counter).toContainText(/reply 1 of [\d,]+/);
  await page.getByRole('button', { name: 'Next recorded decision' }).click();
  await expect(counter).toContainText(/reply 2 of/);
  await expect(page.getByRole('region', { name: 'Answered', exact: true })).toContainText('written by a language model for a simulated person');

  await page.locator('.mx-worlds').getByRole('button', { name: /Local twin/i }).click();
  await expect(page.locator('.prov-empty')).toContainText('No language model was asked anything');
});

test('the methodology matrix lights what was held constant and what each contrast compares', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/methodology');
  for (const id of ['worlds', 'gates', 'contrasts', 'limitations']) await expect(page.locator(`#${id}`)).toHaveCount(1);
  const matrix = page.getByRole('table', { name: /five worlds by six regions/ });
  await expect(matrix.getByRole('row')).toHaveCount(6);
  await expect(matrix.getByRole('cell')).toHaveCount(30);

  await page.getByRole('button', { name: 'Seed', exact: true }).click();
  await expect(matrix.getByRole('cell', { name: /seed 20261213/ })).toHaveCount(30);
  await expect(page.locator('#md-detail')).toContainText('✓ Seed equal in 5 of 5');

  await page.getByRole('button', { name: 'Land', exact: true }).click();
  await expect(page.locator('#md-detail')).toContainText('✓ Atlas hash equal in 5 of 5');

  await page.getByRole('button', { name: 'C4', exact: true }).click();
  await expect(page.locator('.md-cell.mark')).toHaveCount(2);
  await expect(page.locator('#md-detail')).toContainText('Paired regions');

  await page.getByRole('button', { name: 'End population', exact: true }).click();
  await expect(matrix.getByRole('cell', { name: /LOC, region r2.*706 people/ })).toHaveCount(1);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the lab bench validates its world and writes text only', async ({ page }) => {
  await page.goto('/reproduce');
  const bench = page.getByRole('region', { name: 'Laboratory workbench' });
  await expect(bench).toContainText('runs nothing');
  await expect(bench.locator('.wb-status')).toContainText('✓ Valid configuration');
  await bench.getByRole('tab', { name: 'Config YAML' }).click();
  await expect(bench.getByRole('tabpanel')).toContainText('seed:');
  await expect(bench.locator('script')).toHaveCount(0);
});
