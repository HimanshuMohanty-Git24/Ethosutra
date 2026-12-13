import { expect, test, type Page } from '@playwright/test';
import { watchConsole } from './helpers';

interface RunEnd {
  end: { total: number };
}
async function endTotal(page: Page, run: string) {
  const r = await page.request.get(`/data/runs/${run}/run.json`);
  return ((await r.json()) as RunEnd).end.total.toLocaleString('en-US');
}
const skipIntro = (page: Page) => page.addInitScript(() => sessionStorage.setItem('ethosutra-intro-seen', '1'));

test('the opening plays once, can be skipped, and leaves the ways in', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  const skip = page.getByRole('button', { name: /Skip the opening/ });
  await expect(skip).toBeVisible();
  await skip.click();
  await expect(skip).toBeHidden();
  await expect(page.locator('h1').first()).toContainText('Different beliefs');
  await expect(page.getByRole('link', { name: /Enter the century/ })).toHaveAttribute('href', '/story');
  await expect(page.getByRole('link', { name: 'Explore the world' })).toHaveAttribute('href', '/atlas');
  const paths = page.getByRole('navigation', { name: 'Or begin with' });
  await expect(paths.getByRole('link')).toHaveCount(4);
  await expect(paths.getByRole('link', { name: /parallel universes/ })).toHaveAttribute('href', '/universes');
  // once per visit: a reload goes straight to the page
  await page.reload();
  await expect(page.getByRole('button', { name: /Skip the opening/ })).toHaveCount(0);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the year dial scrubs recorded years and reaches the end state', async ({ page }) => {
  const problems = watchConsole(page);
  await skipIntro(page);
  await page.goto('/');
  const dial = page.getByRole('group', { name: 'Travel through the recorded century' });
  const readout = dial.locator('.dial-readout');
  const year = dial.getByRole('slider', { name: 'Year' });
  await expect(year).toBeVisible();
  await year.focus();
  await page.keyboard.press('Home');
  await expect(readout).toContainText('Year 1');
  await expect(readout).toContainText('120 alive');
  await page.keyboard.press('End');
  await expect(readout).toContainText('Year 100');
  await expect(readout).toContainText(`${await endTotal(page, 'v3-chronicles-002')} alive`);
  await expect(dial.getByRole('button', { name: 'Replay the century' })).toBeVisible();
  // another world: the same dial, that world's record
  await dial.getByRole('radiogroup', { name: 'World shown' }).getByRole('radio', { name: /Neutral/i }).click();
  await year.focus();
  await page.keyboard.press('End');
  await expect(readout).toContainText(`${await endTotal(page, 'v3-null-hybrid')} alive`);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('the dial plays and pauses the century', async ({ page }) => {
  await skipIntro(page);
  await page.goto('/');
  const dial = page.getByRole('group', { name: 'Travel through the recorded century' });
  const year = dial.getByRole('slider', { name: 'Year' });
  // the century plays once by itself shortly after load: take over from it, then rewind and play again
  await dial.getByRole('button', { name: 'Pause' }).click();
  await year.focus();
  await page.keyboard.press('Home');
  await expect(year).toHaveValue('0');
  await dial.getByRole('button', { name: 'Play the century' }).click();
  await expect(dial.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.waitForTimeout(1500);
  await dial.getByRole('button', { name: 'Pause' }).click();
  expect(Number(await year.inputValue())).toBeGreaterThan(0);
});

test('reduced motion: no opening, the dial rests on the recorded end state', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const problems = watchConsole(page);
  await page.goto('/');
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Skip the opening/ })).toHaveCount(0);
  const readout = page.locator('.dial-readout');
  await expect(readout).toContainText('Year 100');
  await expect(readout).toContainText(`${await endTotal(page, 'v3-chronicles-002')} alive`);
  expect(problems, problems.join('\n')).toEqual([]);
  await ctx.close();
});

test('the drawing note separates the record from the rendering, and the rooms are listed', async ({ page }) => {
  await skipIntro(page);
  await page.goto('/');
  const note = page.locator('.drawn-note');
  await note.locator('summary').click();
  await expect(note).toContainText(/recorded/i);
  await expect(page.locator('#rooms-title')).toContainText('rooms of a recorded universe');
  await expect(page.locator('.rooms a').first()).toBeVisible();
});
