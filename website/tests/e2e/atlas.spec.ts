import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('a deep link opens the exploratory branch at the right month', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/atlas?run=contact&m=1000');
  const badge = page.locator('.stage-badge');
  await expect(badge).toContainText('Year 84');
  await expect(badge).toContainText('exploratory');
  await expect(page.getByRole('radiogroup', { name: 'Universe' }).getByRole('radio', { checked: true })).toContainText('Contact Branch');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('switching universes, stepping and playing time', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/atlas');
  const badge = page.locator('.stage-badge');
  await expect(badge).toContainText('Year 1');
  await page.getByRole('radiogroup', { name: 'Universe' }).getByRole('radio').nth(2).click();
  await expect(page).toHaveURL(/run=local-twin/);
  await page.getByRole('button', { name: 'Forward one year' }).click();
  await expect(badge).toContainText('Year 2');
  await page.getByRole('button', { name: 'Play the century' }).click();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Pause' }).click();
  const text = await badge.textContent();
  const y = Number(/Year (\d+)/.exec(text ?? '')?.[1]);
  expect(y).toBeGreaterThan(2);
  await expect(page).toHaveURL(/m=\d+/);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('event navigation, layers and the flat map', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/atlas?run=experiment');
  await expect(page.locator('.sb-time')).toHaveText(/· day 1$/);
  await page.getByRole('button', { name: 'Next event' }).click();
  await expect(page.locator('.sb-time')).not.toHaveText(/Year 1 · spring · day 1$/);
  await expect(page).toHaveURL(/m=[1-9]/);
  await page.getByLabel('Fertility').check();
  await expect(page).toHaveURL(/layer=fertility/);
  await page.getByRole('group', { name: 'Rendering' }).getByRole('button', { name: /Flat/ }).click();
  await expect(page.locator('canvas.ring2d, .ring2d canvas').first()).toBeVisible();
  await expect(page).toHaveURL(/view=flat/);
  await page.getByRole('tab', { name: /Events/ }).click();
  await expect(page.locator('.atlas-inspector')).toContainText(/writing|settlement|epidemic/i);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('keyboard: Space plays and pauses the century', async ({ page }) => {
  await page.goto('/atlas?run=neutral');
  await expect(page.locator('.stage-badge')).toContainText('Year 1');
  // the recorded first month has arrived (120 founders), so the page is listening for keys
  await expect(page.locator('.stage-badge')).toContainText('120 alive');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.locator('.stage-badge')).toContainText('Year 2');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Play the century' })).toBeVisible();
});

test('a missing data file shows an error, not a blank page', async ({ page }) => {
  await page.route('**/data/world/atlas.json', (r) => r.fulfill({ status: 404, body: 'not found' }));
  await page.goto('/atlas');
  await expect(page.getByRole('alert')).toContainText('Could not open the world atlas');
});

test('side panels collapse from the keyboard and stay collapsed for the session', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/atlas?run=experiment');
  const layers = page.getByRole('button', { name: 'Layers & camera' });
  await expect(layers).toHaveAttribute('aria-expanded', 'true');
  await layers.focus();
  await page.keyboard.press('Enter');
  await expect(layers).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByLabel('Fertility')).toBeHidden();
  const inspector = page.getByRole('button', { name: 'Inspector', exact: true });
  await inspector.click();
  await expect(inspector).toHaveAttribute('aria-expanded', 'false');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Layers & camera' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Inspector', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Layers & camera' }).click();
  await expect(page.getByLabel('Fertility')).toBeVisible();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('full screen fills the window and Escape leaves it', async ({ page }) => {
  // force the fallback path (no Fullscreen API), the one iPhone Safari takes
  await page.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }));
  await page.goto('/atlas?run=neutral');
  await page.getByRole('button', { name: 'Full screen' }).click();
  await expect(page.locator('.atlas')).toHaveClass(/immersive/);
  await expect(page.getByRole('button', { name: 'Exit full screen' })).toBeVisible();
  await page.locator('body').press('Escape');
  await expect(page.locator('.atlas')).not.toHaveClass(/immersive/);
});

test('a selected settlement shows its recorded life, with citations', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/atlas?run=experiment&m=600');
  await expect(page.locator('.stage-badge')).toContainText('Year 51');
  await page.getByRole('tab', { name: /Settlements/ }).click();
  await page.locator('.set-item').first().click();
  const card = page.locator('.tile-card');
  await expect(card).toContainText('Settlement');
  await expect(card.locator('.set-history')).toContainText(/founded (on day 0|in year \d+)/);
  await expect(card.locator('.set-history')).toContainText('002 #');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('time steps by the month and the readout follows', async ({ page }) => {
  await page.goto('/atlas?run=experiment&m=11');
  const readout = page.locator('.tl-readout');
  await expect(readout).toContainText('Year 1 · month 12 of 12');
  await page.getByRole('button', { name: 'Forward one month' }).click();
  await expect(readout).toContainText('Year 2 · month 1 of 12');
  await page.getByRole('button', { name: 'Back one month' }).click();
  await expect(readout).toContainText('Year 1 · month 12 of 12');
});
