import { expect, test } from '@playwright/test';

test('an evidence drawer opens from its button and closes with Escape', async ({ page }) => {
  await page.goto('/story#hardship');
  const button = page.getByRole('button', { name: /Evidence/ }).first();
  await button.scrollIntoViewIfNeeded();
  await button.click();
  const drawer = page.locator('dialog.evidence-drawer[open]');
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText(/Run/);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
});

test('an evidence drawer is deep-linkable', async ({ page }) => {
  await page.goto('/story#evidence-story-population');
  const drawer = page.locator('dialog.evidence-drawer[open]');
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText('v3-chronicles-002');
});
