import { expect, test } from '@playwright/test';
import meta from '../../src/lib/site-meta.json' with { type: 'json' };
import { scrollThrough, watchConsole } from './helpers';

const ROUTES = [
  ...meta.destinations.map((d) => d.path),
  '/civilizations/stoic',
  '/civilizations/machiavellian',
  '/people/experiment/r3-p0011',
  '/people/r3-p0011',
];

for (const path of ROUTES) {
  test(`route ${path} renders without console errors`, async ({ page }, info) => {
    const problems = watchConsole(page);
    const res = await page.goto(path);
    expect(res?.status()).toBeLessThan(400);
    await expect(page.locator('h1').first()).toBeAttached();
    await expect(page.locator('main')).toBeVisible();
    await expect(page).toHaveTitle(/Ethosutra|ETHOSUTRA|Living Archive/i);
    await scrollThrough(page);
    await page.waitForTimeout(400);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath('top.png') });
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

test('an unknown route shows the not-found room', async ({ page }) => {
  await page.goto('/no-such-room');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('never recorded');
  await expect(page.locator('main a[href="/atlas"]').first()).toBeVisible();
});
