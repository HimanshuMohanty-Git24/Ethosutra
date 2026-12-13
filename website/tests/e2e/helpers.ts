import type { Page } from '@playwright/test';

/** Messages that come from libraries or the software renderer, not from the site. */
const BENIGN = [
  /THREE\.Clock: This module has been deprecated/i, // emitted inside @react-three/fiber
  /GPU stall due to ReadPixels/i,
  /GL Driver Message/i,
  /Automatic fallback to software WebGL/i,
  /WebGL.*(performance|software)/i,
];

/** Collects console errors and warnings plus uncaught page errors. */
export function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    const text = m.text();
    if (BENIGN.some((r) => r.test(text))) return;
    problems.push(`${m.type()}: ${text}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

/** Scrolls the whole page in steps so lazy sections mount. */
export async function scrollThrough(page: Page, step = 700) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += step) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' as ScrollBehavior }), y);
    await page.waitForTimeout(60);
  }
}
