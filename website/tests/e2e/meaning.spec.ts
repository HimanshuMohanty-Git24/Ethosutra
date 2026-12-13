import { expect, test } from '@playwright/test';
import { scrollThrough, watchConsole } from './helpers';

// The rooms of meaning: The Voices, Beyond the World, About and the Research Archive. Expected numbers are the
// recorded Season One values in public/data (run.json, conversations.json, credits.json).

test('the voices: the observatory draws every reply and the reading room filters them', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/voices');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('A model answered');
  await expect(page.getByRole('img', { name: /Every recorded model reply of Season One/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /The Experiment 539/ })).toBeVisible();

  const room = page.locator('.room');
  await room.scrollIntoViewIfNeeded();
  await expect(room.locator('.room-count')).toContainText('539 of 539 replies');
  await room.getByLabel('World').selectOption({ label: 'The Contact Branch (own replies, years 60–100)' });
  await expect(room.locator('.room-count')).toContainText('of 181 replies');
  await room.getByLabel('Service level').selectOption('astra');
  await expect(room.locator('.room-count')).toContainText('6 of 181 replies');
  await expect(room.locator('.rcard').first()).toContainText('model-written');

  // the word counts show their method
  await expect(page.locator('details.method summary').first()).toBeAttached();
  expect(problems, problems.join('\n')).toEqual([]);
});

test('beyond the world: plates with credited images, a net drawn from the record, no claim to minds', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/beyond');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Beyond');
  await expect(page.locator('.b-epigraph')).toContainText('Two birds, inseparable friends');
  await scrollThrough(page);

  // every exhibited image says what it shows, and every plate image carries a credit line from the credits files
  const images = page.locator('.b-art img');
  // cave, dreamer, butterfly, two Blakes, Flammarion and Earthrise (the deep field and the pale blue dot sit outside .b-art)
  await expect(images).toHaveCount(7);
  for (const alt of await images.evaluateAll((els) => els.map((e) => e.getAttribute('alt') ?? ''))) expect(alt.length).toBeGreaterThan(20);
  await expect(page.locator('#cave .b-credit')).toContainText('CC0');
  await expect(page.locator('#dreamer .b-credit')).toContainText('Cleveland Museum of Art');

  // Indra's net: no thread in the pre-registered worlds, recorded threads in the contact branch
  const net = page.locator('#indra');
  await net.scrollIntoViewIfNeeded();
  await expect(net.getByRole('img')).toHaveAttribute('aria-label', /No thread joins any two peoples/);
  await net.getByRole('button', { name: /contact branch/ }).click();
  await expect(net.getByRole('img')).toHaveAttribute('aria-label', /Coloured threads join the peoples who met/);
  await expect(net.locator('.b-indra-cap')).toContainText('6 first meetings');

  // alignment in miniature reads the end populations from the record
  const matrix = page.getByRole('table', { name: /People alive at the end of year 100/ });
  await expect(matrix).toContainText('304');
  await expect(matrix).toContainText('278');
  await expect(matrix).toContainText('2,276');

  // other minds: the raw record beside the model's words, and the explicit non-claim
  const minds = page.locator('.b-minds');
  // the replies load when the section comes near the viewport; a fast scripted scroll can pass it between frames
  await minds.scrollIntoViewIfNeeded();
  await expect(minds.locator('.b-row-raw').first()).toContainText('"r3-p0012"');
  await expect(minds.locator('.b-reply').first()).toBeVisible();
  await expect(minds).toContainText('Ethosutra makes no claim that its people were conscious.');
  await expect(page.locator('.b-principle')).toHaveText('We created the world, not its destiny.');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('about: the name, the principles and every credited asset', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/about');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('ethos');
  await expect(page.locator('.about-etym')).toContainText('A thread');
  await expect(page.locator('.about-principles li')).toHaveCount(7);
  await expect(page.locator('.lic-grid')).toContainText('Zlib');
  const credits = page.locator('#asset-credits .credit-list li');
  await credits.first().scrollIntoViewIfNeeded();
  // 16 assets in assets/credits.json and 1 in assets/meaning/CREDITS.json
  await expect(credits).toHaveCount(17);
  await expect(page.locator('#asset-credits')).toContainText('Anantasayan');
  expect(problems, problems.join('\n')).toEqual([]);
});

test('archive: a plain visit opens at the top with what the archive holds', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/archive');
  const ledger = page.locator('.archive-ledger');
  await expect(ledger).toContainText('32');
  await expect(ledger).toContainText('1,558,045');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(50);
  for (const id of ['documents', 'datasets', 'citation']) await expect(page.locator(`#${id}`)).toHaveCount(1);
  expect(problems, problems.join('\n')).toEqual([]);
});
