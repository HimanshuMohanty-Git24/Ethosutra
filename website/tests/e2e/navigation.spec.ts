import { expect, test } from '@playwright/test';
import meta from '../../src/lib/site-meta.json' with { type: 'json' };

// the home page plays a short opening once per visit; these tests are about navigation, so mark it as seen
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('ethosutra-intro-seen', '1'));
});

test('skip link moves focus to the main content', async ({ page }) => {
  await page.goto('/findings');
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await skip.press('Enter');
  await expect(page).toHaveURL(/#main$/);
});

test('the index overlay lists every destination and closes with Escape', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Index/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Museum directory' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link')).toHaveCount(meta.destinations.length);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: /Index/ }).click();
  await dialog.getByRole('link', { name: /Reproduction Laboratory/ }).click();
  await expect(page).toHaveURL(/\/reproduce$/);
  await expect(dialog).toBeHidden();
});

test('primary navigation reaches the atlas (desktop)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the primary nav collapses into the index on small screens');
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Atlas' }).click();
  await expect(page).toHaveURL(/\/atlas/);
  await expect(page.getByRole('radiogroup', { name: 'Universe' })).toBeVisible();
});

test('the motion toggle persists across reloads', async ({ page }) => {
  await page.goto('/about');
  const toggle = page.getByRole('button', { name: /Motion:/ });
  await toggle.click();
  await expect(toggle).toHaveText(/Motion: off/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/no-motion/);
  await page.getByRole('button', { name: /Motion:/ }).click();
  await expect(page.locator('html')).not.toHaveClass(/no-motion/);
});
