import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { scrollThrough } from './helpers';

// Release audit, 2026-12-13: layouts that ran wider than the screen, and the accessibility checks that only fail on a
// phone or under WCAG 2.2. Each case below was a measured defect before it was fixed.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('ethosutra-intro-seen', '1'));
});

async function overflow(page: Page) {
  await expect(page.locator('main h1').first()).toBeAttached({ timeout: 30_000 });
  await scrollThrough(page);
  await page.waitForTimeout(500);
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test.describe('on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone layouts');
  // a wide table pushed the page sideways (Findings, a life, Voices), a claim badge would not wrap (Beyond),
  // and the century clock and chart labels ran off the edge
  for (const path of ['/people/experiment/r3-p0011', '/findings', '/voices', '/beyond', '/bovi', '/story', '/civilizations/buddhist']) {
    test(`${path} fits the screen`, async ({ page }) => {
      await page.goto(path);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test('scrollable tables can be reached from the keyboard, and the machine diagram keeps its names', async ({ page }) => {
    for (const path of ['/methodology', '/architecture']) {
      await page.goto(path);
      await expect(page.locator('main h1').first()).toBeVisible();
      await scrollThrough(page);
      const { violations } = await new AxeBuilder({ page }).withRules(['scrollable-region-focusable', 'aria-command-name', 'label-content-name-mismatch']).analyze();
      expect(violations.map((v) => `${path} ${v.id} (${v.nodes.length})`)).toEqual([]);
    }
  });
});

test.describe('on a tablet', () => {
  test.skip(({ isMobile }) => isMobile, 'set from the desktop project');
  // at 1024 px the two-column heads of the six peoples left the century clock 538 px wide in a narrower column
  for (const [w, h] of [
    [1024, 768],
    [768, 1024],
  ]) {
    for (const path of ['/civilizations', '/civilizations/buddhist', '/story']) {
      test(`${path} fits a ${w} px screen`, async ({ page }) => {
        await page.setViewportSize({ width: w!, height: h! });
        await page.goto(path);
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        // no chart label runs past the right edge either
        const clipped = await page.evaluate(() =>
          Array.from(document.querySelectorAll('svg text'))
            .filter((t) => !t.closest('.gen-scroll, .table-wrap'))
            .map((t) => t.getBoundingClientRect())
            .filter((r) => r.width > 0 && r.right > document.documentElement.clientWidth + 1).length,
        );
        expect(clipped).toBe(0);
      });
    }
  }

  test('the archive contents list meets the WCAG 2.2 target spacing', async ({ page }) => {
    await page.goto('/archive');
    await expect(page.locator('.doc-toc a').first()).toBeVisible({ timeout: 30_000 });
    const { violations } = await new AxeBuilder({ page }).withRules(['target-size']).include('.doc-toc').analyze();
    expect(violations.map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
  });
});
