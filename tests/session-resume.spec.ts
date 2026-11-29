import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pace } from './fixtures/pace';

/**
 * Re-entry and restart behaviour: unfinished decks resume silently but never
 * show a secret straight away; restart, play again and finished decks land on
 * the start screen (shuffle switch, fresh seed); a stale save is dropped.
 */

const VERSION = '2026-01-07T00:00:00Z';
const CHARADES_ID = 'animals-en-charades';
const JUSTONE_ID = 'simple-words-en-justone';

function deck(deckId: string, gameType: string, cards: object[]) {
  return {
    schemaVersion: 1, deckId, version: VERSION, name: `Resume ${gameType}`, gameType,
    language: 'en', difficulty: 'easy', topics: [], nsfw: false, cards,
  };
}

const CHARADES = deck(CHARADES_ID, 'charades', [
  'Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliet',
].map((prompt) => ({ cardId: prompt.toLowerCase(), type: 'charades', prompt })));

const JUSTONE = deck(JUSTONE_ID, 'justone', [
  { cardId: 'a', type: 'justone', target: 'Alpha' },
  { cardId: 'b', type: 'justone', target: 'Bravo' },
]);

const TWO_CARDS = deck(CHARADES_ID, 'charades', [
  { cardId: 'a', type: 'charades', prompt: 'Alpha' },
  { cardId: 'b', type: 'charades', prompt: 'Bravo' },
]);

async function open(page: Page, fixture: { deckId: string }) {
  await page.route(`**/decks/${fixture.deckId}.json`, (route) => route.fulfill({ json: fixture }));
  await page.goto(`/play/${fixture.deckId}`);
}

const start = async (page: Page) => {
  await pace(page);
  await page.getByRole('button', { name: /^start game$/i }).click();
};
const gotIt = async (page: Page) => {
  await pace(page);
  await page.getByRole('button', { name: /got it/i }).click();
};
const shuffleSwitch = (page: Page) => page.getByRole('switch', { name: /shuffle/i });
const storedSession = (page: Page, deckId: string) =>
  page.evaluate((id) => JSON.parse(localStorage.getItem(`kea.session.${id}`) ?? 'null'), deckId);

async function restart(page: Page) {
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restart' }).click();
}

async function expectStartScreen(page: Page) {
  await expect(page.getByRole('button', { name: /^start game$/i })).toBeVisible();
  await expect(shuffleSwitch(page)).toBeVisible();
  await expect(page.getByRole('button', { name: /resume game/i })).toHaveCount(0);
}

test.describe('session resume (S2-S5)', () => {
  test('S2: an unfinished deck resumes silently on reload', async ({ page }) => {
    await open(page, CHARADES);
    await start(page);
    await gotIt(page);
    await page.reload();
    await expect(page.getByText('Bravo', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /start game/i })).toHaveCount(0);
  });

  test('S2: a finished deck reopens on the start screen', async ({ page }) => {
    await open(page, TWO_CARDS);
    await start(page);
    await gotIt(page);
    await gotIt(page);
    await expect(page.getByRole('heading', { name: 'Deck Complete!' })).toBeVisible();
    await page.reload();
    await expectStartScreen(page);
  });

  test('S2: Restart (confirmed) lands on the start screen with the shuffle switch', async ({ page }) => {
    await open(page, CHARADES);
    await start(page);
    await gotIt(page);
    await restart(page);
    await expectStartScreen(page);
    await start(page);
    await expect(page.getByText('Alpha', { exact: true })).toBeVisible();
  });

  test('S2: Play again lands on the start screen with the shuffle switch', async ({ page }) => {
    await open(page, TWO_CARDS);
    await start(page);
    await gotIt(page);
    await gotIt(page);
    await pace(page);
    await page.getByRole('button', { name: /play again/i }).click();
    await expectStartScreen(page);
  });

  test('S5: starting with shuffle on gets a fresh seed after Restart and Play again', async ({ page }) => {
    await open(page, CHARADES);
    const seeds: string[] = [];
    const startShuffled = async () => {
      await shuffleSwitch(page).check();
      await start(page);
      seeds.push((await storedSession(page, CHARADES_ID)).data.shuffleSeed);
    };
    await startShuffled();
    await restart(page);
    await startShuffled();
    expect(seeds[0]).toBeTruthy();
    expect(seeds[1]).toBeTruthy();
    expect(seeds[1]).not.toBe(seeds[0]);
  });

  test('S3: Just One re-entry shows a cover before the word', async ({ page }) => {
    await open(page, JUSTONE);
    await start(page);
    await expect(page.getByText('Alpha', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('resume-cover')).toBeVisible();
    await expect(page.getByText('Alpha', { exact: true })).toHaveCount(0);
    expect(await page.content()).not.toContain('Alpha');
    await page.getByRole('button', { name: /show the word/i }).click();
    await expect(page.getByText('Alpha', { exact: true })).toBeVisible();
    await expect(page.getByTestId('resume-cover')).toHaveCount(0);
  });

  test('S3: Charades has no cover on re-entry', async ({ page }) => {
    await open(page, CHARADES);
    await start(page);
    await page.reload();
    await expect(page.getByText('Alpha', { exact: true })).toBeVisible();
    await expect(page.getByTestId('resume-cover')).toHaveCount(0);
  });

  test('S3: Situation re-entry hides the solution until the keeper confirms again', async ({ page }) => {
    await page.goto('/play/sample-en-situation');
    await start(page);
    await page.getByTestId('situation-pick-sit-001').click();
    await pace(page);
    await page.getByRole('button', { name: 'Keeper: show solution' }).click();
    await page.getByRole('button', { name: "I'm the keeper, show it" }).click();
    await page.getByRole('button', { name: '+1 question' }).click();
    await expect(page.getByTestId('situation-solution')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('situation-solution')).toHaveCount(0);
    expect(await page.content()).not.toContain('Her son had just qualified as a bus driver');
    await pace(page);
    await page.getByRole('button', { name: 'Keeper: show solution' }).click();
    await page.getByRole('button', { name: "I'm the keeper, show it" }).click();
    await expect(page.getByTestId('situation-solution')).toContainText('Her son had just qualified');
    await expect(page.getByTestId('situation-question-count')).toHaveText('1');
  });

  test('S4: a stale save shows Start only and is removed', async ({ page }) => {
    await open(page, CHARADES);
    await start(page);
    await gotIt(page);
    await page.unroute(`**/decks/${CHARADES_ID}.json`);
    await page.route(`**/decks/${CHARADES_ID}.json`, (route) =>
      route.fulfill({ json: { ...CHARADES, version: '2026-02-02T00:00:00Z' } })
    );
    await page.reload();
    await expectStartScreen(page);
    expect(await storedSession(page, CHARADES_ID)).toBeNull();
    await start(page);
    await expect(page.getByText('Alpha', { exact: true })).toBeVisible();
  });

  test('S4: a stale Situation save (onResume module) shows Start only and Start works', async ({ page }) => {
    const id = 'sample-en-situation';
    const real = JSON.parse(readFileSync(`public/decks/${id}.json`, 'utf8'));
    await page.goto(`/play/${id}`);
    await start(page);
    await page.getByTestId('situation-pick-sit-001').click();
    await pace(page);
    expect(await storedSession(page, id)).not.toBeNull();
    await page.route(`**/decks/${id}.json`, (route) =>
      route.fulfill({ json: { ...real, version: '2099-01-01T00:00:00Z' } })
    );
    await page.reload();
    await expectStartScreen(page);
    expect(await storedSession(page, id)).toBeNull();
    await start(page);
    await expect(page.getByTestId('situation-pick-sit-001')).toBeVisible();
  });

  test('S5: Restart and Play again keep the shuffle choice', async ({ page }) => {
    await open(page, CHARADES);
    await shuffleSwitch(page).check();
    await start(page);
    await page.reload();
    await expect(page.getByText(/of 10/)).toBeVisible();
    await restart(page);
    await expect(shuffleSwitch(page)).toBeChecked();
  });

  test('S5: Play again keeps the shuffle choice', async ({ page }) => {
    await open(page, TWO_CARDS);
    await shuffleSwitch(page).check();
    await start(page);
    await gotIt(page);
    await page.reload();
    await gotIt(page);
    await pace(page);
    await page.getByRole('button', { name: /play again/i }).click();
    await expect(shuffleSwitch(page)).toBeChecked();
  });

  test('S5: Restart keeps the Situation keeper mode', async ({ page }) => {
    const id = 'sample-en-situation';
    await page.goto(`/play/${id}`);
    await start(page);
    await page.getByTestId('situation-pick-sit-001').click();
    await pace(page);
    // The mode picker needs the AI Worker, so set the saved mode directly.
    await page.evaluate((key) => {
      const saved = JSON.parse(localStorage.getItem(key)!);
      saved.data.mode = 'solo';
      localStorage.setItem(key, JSON.stringify(saved));
    }, `kea.session.${id}`);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Restart', exact: true })).toBeVisible();
    await restart(page);
    await expectStartScreen(page);
    await start(page);
    await expect(page.getByTestId('situation-picker')).toBeVisible();
    expect((await storedSession(page, id)).data.mode).toBe('solo');
  });
});
