import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import meta from '../../src/lib/site-meta.json' with { type: 'json' };
import { scrollThrough } from './helpers';

// Automated WCAG 2.1 A/AA audit of every room (axe-core). Serious and critical violations fail the test; the rest
// are printed. Canvas and WebGL drawings are outside axe's reach: their text alternatives are tested elsewhere.
const ROUTES = [...meta.destinations.map((d) => d.path), '/civilizations/control', '/people/experiment/r3-p0011'];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('ethosutra-intro-seen', '1'));
});

for (const path of ROUTES) {
  test(`accessibility ${path}`, async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'one audit per room is enough; layout differences are covered by the route tests');
    await page.goto(path);
    await expect(page.locator('main h1').first()).toBeVisible();
    await scrollThrough(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const lines = violations.map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0]?.target.join(' ')}`);
    if (lines.length) console.log(`${path}\n  ${lines.join('\n  ')}`);
    const blocking = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(blocking.map((v) => `${v.id} (${v.nodes.length})`), lines.join('\n')).toEqual([]);
  });
}
