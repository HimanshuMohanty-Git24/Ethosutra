import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('the config builder previews YAML and validates it against the schema', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/reproduce');
  const status = page.locator('.builder-status');
  await status.scrollIntoViewIfNeeded();
  await expect(status).toContainText('✓ Valid against ExperimentV3Config');
  await page.getByLabel('Random seed').fill('424242');
  await expect(page.locator('.builder-out pre').first()).toContainText('seed: 424242');
  await page.getByLabel('Founders per society').fill('1');
  await expect(status).toContainText('✕');
  await expect(page.locator('.issues')).toContainText('founders_per_society');
  await page.getByLabel('Founders per society').fill('20');
  await expect(status).toContainText('✓ Valid');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('copy buttons copy the command text and never run it', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/reproduce');
  const copy = page.getByRole('button', { name: /^Copy/ }).first();
  await copy.scrollIntoViewIfNeeded();
  await copy.click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text.length).toBeGreaterThan(3);
  await expect(page.getByRole('button', { name: /Copied/ }).first()).toBeVisible();
});

test('the archive renders a research document with its contents', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/archive');
  await expect(page.locator('main')).toContainText('Season One');
  await expect(page.locator('main script')).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});
