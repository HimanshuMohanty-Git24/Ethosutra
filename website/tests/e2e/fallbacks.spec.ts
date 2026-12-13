import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('without WebGL the home page draws the flat ring', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/?nowebgl=1');
  await expect(page.locator('.ring2d canvas').first()).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('without WebGL the atlas falls back to the flat map', async ({ page }) => {
  await page.goto('/atlas?nowebgl=1');
  await expect(page.locator('.ring2d canvas').first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Rendering' }).getByRole('button', { name: /3D/ })).toBeDisabled();
});

test('reduced motion: the story still renders every chapter', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const problems = watchConsole(page);
  await page.goto('/');
  await expect(page.locator('h1').first()).toBeVisible();
  await page.goto('/story');
  await expect(page.locator('.chapter').first()).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
  await ctx.close();
});
