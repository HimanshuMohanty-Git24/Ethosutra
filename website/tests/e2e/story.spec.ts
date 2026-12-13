import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('the century opens with a river of time that scrubs, plays and changes world', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/story');
  const river = page.locator('.river');
  await expect(river.locator('svg[role="img"]')).toBeVisible();
  await page.waitForTimeout(1200); // let the opening autoplay begin
  await page.getByRole('slider', { name: 'Year of the century' }).fill('45');
  await expect(page.locator('.rc-year')).toHaveText('Year 45');
  await expect(page.locator('.river-ticker')).toContainText('writing');
  await page.getByRole('radio', { name: 'The neutral world' }).click();
  await expect(page.getByRole('radio', { name: 'The neutral world' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.rr-world')).toHaveText('the neutral world');
  const play = page.locator('.river-play');
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('slider', { name: 'Year of the century' }).fill('100');
  await expect(page.locator('.rr-total .numeral')).toHaveText('278');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('reading the chapters moves the clock through recorded time', async ({ page, isMobile }) => {
  await page.goto('/story');
  await expect(page.locator('#hardship .chapter-time')).toBeAttached();
  await page.locator('#hardship').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.mouse.wheel(0, 200);
  const clock = isMobile ? page.locator('.chronometer.shown .cm-year') : page.locator('.time-rail.shown .tr-year');
  await expect(clock).toHaveText(/^Year \d+$/);
  await expect(page.locator('#hardship .chapter-time')).toContainText('Year 9 to year 45');
  // lazy chapters above may still grow, so scroll again until the page settles
  await expect(async () => {
    await page.locator('#later').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.mouse.wheel(0, 100);
    await expect(clock).toHaveText('Year 100', { timeout: 1500 });
  }).toPass({ timeout: 20_000 });
});

test('reduced motion: the river shows the whole century at once', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto('/story');
  await expect(page.locator('.rc-year')).toHaveText('Year 100');
  await expect(page.locator('.river-play')).toHaveText('Replay the century');
  await ctx.close();
});
