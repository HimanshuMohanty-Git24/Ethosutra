import { expect, test } from '@playwright/test';
import { scrollThrough, watchConsole } from './helpers';

test('findings: the opening shows the three endings and the fifteen measures', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/findings');
  const field = page.locator('.pf-stage canvas');
  await expect(field).toBeVisible();
  await expect(field).toHaveAttribute('aria-label', /The Experiment: 304 people; The Neutral World: 278 people; The Local Twin: 2,276 people/, { timeout: 20_000 });
  await expect(page.locator('.fo-kicker')).toContainText('13');
  const cells = page.getByRole('group', { name: 'The fifteen pre-registered measures' }).getByRole('button');
  await expect(cells).toHaveCount(15);
  const deaths = page.getByRole('button', { name: /^Deaths, \d of 6 outside the neutral range: not reproduced by the neutral world/ });
  await deaths.click();
  await expect(deaths).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Measure: Deaths' })).toContainText('not reproduced by the neutral world');
  await expect(page.locator('.bovi-card')).toContainText('12 children');
  await expect(page.locator('.bovi-card')).toContainText('No children');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('findings: every finding has an evidence drawer', async ({ page }) => {
  await page.goto('/findings');
  const buttons = page.getByRole('button', { name: /Evidence/ });
  await expect(buttons.first()).toBeAttached();
  await scrollThrough(page);
  expect(await buttons.count()).toBeGreaterThanOrEqual(6);
  await buttons.nth(1).scrollIntoViewIfNeeded();
  await buttons.nth(1).click();
  await expect(page.locator('dialog.evidence-drawer[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.evidence-drawer[open]')).toHaveCount(0);
});
