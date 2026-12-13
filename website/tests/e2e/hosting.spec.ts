import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { scrollThrough, watchConsole } from './helpers';

// The Content Security Policy the static host sends (public/_headers, Cloudflare Pages). `vite preview` does not read
// that file, so the tests add the header to every HTML response themselves.
const HEADERS = readFileSync(join(import.meta.dirname, '../../public/_headers'), 'utf8');
const CSP = /Content-Security-Policy:\s*(.+)/.exec(HEADERS)?.[1]?.trim() ?? '';

const ROOMS = ['/', '/story', '/atlas', '/civilizations', '/civilizations/stoic', '/universes', '/people', '/people/experiment/r3-p0011', '/findings', '/methodology', '/architecture', '/voices', '/reproduce', '/beyond', '/archive', '/about', '/atlas?nowebgl=1', '/?nowebgl=1'];

test.describe('under the production Content Security Policy', () => {
  test.skip(({ isMobile }) => isMobile, 'the policy does not depend on the screen');
  test.beforeEach(async ({ page, context }) => {
    expect(CSP).toContain("script-src 'self'");
    await context.addInitScript(() => sessionStorage.setItem('ethosutra-intro-seen', '1'));
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue();
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': CSP } });
    });
  });

  for (const path of ROOMS) {
    test(`room ${path} draws without a policy violation or console error`, async ({ page }) => {
      const problems = watchConsole(page);
      const violations: string[] = [];
      await page.exposeFunction('__cspViolation', (v: string) => violations.push(v));
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { __cspViolation: (v: string) => void }).__cspViolation(`${e.violatedDirective} ${e.blockedURI}`));
      });
      await page.goto(path);
      await expect(page.locator('main h1').first()).toBeAttached({ timeout: 30_000 });
      await scrollThrough(page);
      await page.waitForTimeout(800);
      expect(violations).toEqual([]);
      expect(problems).toEqual([]);
    });
  }

  test('the lab validates its configuration without generating code', async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto('/reproduce');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(/Loading the schema/)).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator('main')).not.toContainText('could not be opened');
    expect(problems).toEqual([]);
  });
});

test('the retired Butterfly Effect room redirects permanently to the parallel universes', () => {
  // Cloudflare Pages reads public/_redirects; `vite preview` does not, so the rule is checked as written.
  const rules = readFileSync(join(import.meta.dirname, '../../public/_redirects'), 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => l.trim().split(/\s+/));
  for (const from of ['/bovi', '/bovi/']) expect(rules).toContainEqual([from, '/universes/', '301']);
});

test('a room that fails to load shows the museum’s error room, with its navigation intact', async ({ page }) => {
  await page.route(/\/assets\/Findings-[^/]+\.js$/, (route) => route.abort());
  await page.goto('/about');
  await expect(page.locator('main h1').first()).toBeAttached();
  await page.locator('a[href="/findings"]:visible').first().click();
  await expect(page.getByRole('heading', { level: 1, name: /could not be opened/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload this page' })).toBeVisible();
  await expect(page.locator('header.site-header')).toBeVisible();
  await expect(page.locator('footer.site-footer')).toBeAttached();
});

test('without JavaScript the entry still states the record in brief', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: test.info().project.use.baseURL });
  const page = await ctx.newPage();
  await page.goto('/findings');
  const summary = page.locator('.noscript-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('13 of 15 measures');
  await expect(summary).toContainText('1,558,045 event records');
  await expect(summary.locator('a').first()).toHaveAttribute('href', '/data/docs/research__season-one__research-summary.md');
  await ctx.close();
});
