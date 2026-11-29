import { test, expect, type Locator, type Page } from '@playwright/test';

/**
 * S1: a double tap (two taps ~150 ms apart) is one game action. The second tap
 * is ignored, including when a new button has appeared under the finger.
 * Taps 600 ms apart are two real actions.
 */

const VERSION = '2026-01-07T00:00:00Z';

function deck(deckId: string, gameType: string, cards: object[]) {
  return {
    schemaVersion: 1, deckId, version: VERSION, name: `Tap ${gameType}`, gameType,
    language: 'en', difficulty: 'easy', topics: [], nsfw: false, cards,
  };
}

const NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta'];

const FIXTURES = {
  charades: deck('animals-en-charades', 'charades',
    NAMES.map((p) => ({ cardId: p.toLowerCase(), type: 'charades', prompt: p }))),
  justone: deck('simple-words-en-justone', 'justone',
    NAMES.map((p) => ({ cardId: p.toLowerCase(), type: 'justone', target: p }))),
  trivia: deck('general-knowledge-en-trivia', 'trivia',
    NAMES.map((p) => ({
      cardId: p.toLowerCase(), type: 'trivia', format: 'open', question: `Question ${p}?`, answerText: `Answer ${p}`,
    }))),
  taboo: deck('everyday-words-en-taboo', 'taboo',
    NAMES.map((p) => ({ cardId: p.toLowerCase(), type: 'taboo', target: p, forbidden: ['f1', 'f2', 'f3', 'f4', 'f5'] }))),
  monikers: deck('pop-culture-en-monikers', 'monikers',
    NAMES.map((p) => ({ cardId: p.toLowerCase(), type: 'monikers', phrase: p }))),
};

test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

async function openAndStart(page: Page, fixture: { deckId: string }) {
  await page.route(`**/decks/${fixture.deckId}.json`, (route) => route.fulfill({ json: fixture }));
  await page.goto(`/play/${fixture.deckId}`);
  await page.getByRole('button', { name: /^start game$/i }).click();
  await page.waitForTimeout(600); // past the guard window: the next tap is a new action
}

const card = (page: Page, text: string) => page.getByText(text, { exact: true });
const button = (page: Page, name: RegExp) => page.getByRole('button', { name });

/** Two touch taps at the centre of the target, 150 ms apart (or `gap`). */
async function tapTwice(page: Page, target: Locator, gap = 150) {
  const box = await target.boundingBox();
  if (!box) throw new Error('target has no box');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(gap);
  await page.touchscreen.tap(x, y);
}

/** One tap, then wait past the guard window so the next tap counts. */
async function tapOnce(page: Page, target: Locator) {
  await target.tap();
  await page.waitForTimeout(600);
}

/** Let the exit animation of the old card finish. */
const settle = (page: Page) => page.waitForTimeout(900);

test.describe('tap guard: standard stack', () => {
  test('Charades: double tap Got it consumes one card', async ({ page }) => {
    await openAndStart(page, FIXTURES.charades);
    await tapTwice(page, button(page, /got it/i));
    await settle(page);
    await expect(card(page, 'Bravo')).toBeVisible();
    await expect(card(page, 'Charlie')).toHaveCount(0);
  });

  test('Charades: double tap Pass consumes one card', async ({ page }) => {
    await openAndStart(page, FIXTURES.charades);
    await tapTwice(page, button(page, /^pass$/i));
    await settle(page);
    await expect(card(page, 'Bravo')).toBeVisible();
    await expect(card(page, 'Charlie')).toHaveCount(0);
  });

  test('Just One: double tap Pass consumes one card', async ({ page }) => {
    await openAndStart(page, FIXTURES.justone);
    await tapTwice(page, button(page, /^pass$/i));
    await settle(page);
    await expect(card(page, 'Bravo')).toBeVisible();
    await expect(card(page, 'Charlie')).toHaveCount(0);
  });

  test('Trivia: double tap Pass consumes one card', async ({ page }) => {
    await openAndStart(page, FIXTURES.trivia);
    await tapTwice(page, button(page, /^pass$/i));
    await settle(page);
    await expect(card(page, 'Question Bravo?')).toBeVisible();
    await expect(card(page, 'Question Charlie?')).toHaveCount(0);
  });

  test('Taboo: double tap Start timer does not score the card', async ({ page }) => {
    await openAndStart(page, FIXTURES.taboo);
    await tapTwice(page, button(page, /start timer/i));
    await settle(page);
    await expect(card(page, 'Alpha')).toBeVisible();
    await expect(card(page, 'Bravo')).toHaveCount(0);
    await expect(button(page, /got it/i)).toBeVisible();
  });

  test('Taboo: double tap Got it scores one card and the turn clock keeps running', async ({ page }) => {
    await openAndStart(page, FIXTURES.taboo);
    await tapOnce(page, button(page, /start timer/i));
    await tapTwice(page, button(page, /got it/i));
    await settle(page);
    await expect(card(page, 'Bravo')).toBeVisible();
    await expect(card(page, 'Charlie')).toHaveCount(0);
    await expect(button(page, /start timer/i)).toHaveCount(0);
  });

  test('Charades: a swipe followed by a tap is one action', async ({ page }) => {
    await openAndStart(page, FIXTURES.charades);
    // Swipe right with touch events via CDP, then tap Got it right after.
    const cdp = await page.context().newCDPSession(page);
    const steps = [[200, 300], [240, 300], [300, 300], [340, 300]];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 300 }] });
    for (const [x, y] of steps) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(100);
    const got = button(page, /got it/i);
    const box = await got.boundingBox();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await settle(page);
    await expect(card(page, 'Bravo')).toBeVisible();
    await expect(card(page, 'Charlie')).toHaveCount(0);
  });

  test('taps 600 ms apart are two actions', async ({ page }) => {
    await openAndStart(page, FIXTURES.charades);
    await tapTwice(page, button(page, /got it/i), 600);
    await settle(page);
    await expect(card(page, 'Charlie')).toBeVisible();
  });

  test('completion screen: double tap on the last Got it stays on the screen', async ({ page }) => {
    const two = deck('animals-en-charades', 'charades', [
      { cardId: 'a', type: 'charades', prompt: 'Alpha' },
      { cardId: 'b', type: 'charades', prompt: 'Bravo' },
    ]);
    await openAndStart(page, two);
    await tapOnce(page, button(page, /got it/i));
    // Aim at where Got it is, then let the second tap land on whatever is there.
    await tapTwice(page, button(page, /got it/i));
    await page.waitForTimeout(1200);
    await expect(page.getByRole('heading', { name: 'Deck Complete!' })).toBeVisible();
    expect(new URL(page.url()).pathname).toContain('/play/');
  });
});

test.describe('tap guard: Monikers', () => {
  test('double tap Correct scores one card', async ({ page }) => {
    await openAndStart(page, FIXTURES.monikers);
    await tapTwice(page, button(page, /correct/i));
    await settle(page);
    await expect(card(page, 'Bravo')).toBeVisible();
    await expect(card(page, 'Charlie')).toHaveCount(0);
  });

  test('double tap the hourglass keeps the Turn Ended overlay up', async ({ page }) => {
    await openAndStart(page, FIXTURES.monikers);
    await tapTwice(page, button(page, /end turn/i));
    await settle(page);
    await expect(page.getByText('Turn Ended!')).toBeVisible();
    await expect(button(page, /start turn/i)).toBeVisible();
  });

  test('double tap Start turn does not score the first card unseen', async ({ page }) => {
    await openAndStart(page, FIXTURES.monikers);
    await tapOnce(page, button(page, /end turn/i));
    await tapTwice(page, button(page, /start turn/i));
    await settle(page);
    await expect(card(page, 'Alpha')).toBeVisible();
    await expect(card(page, 'Bravo')).toHaveCount(0);
  });

  test('double tap Correct on the last card lands on Round complete and stays', async ({ page }) => {
    const three = deck('pop-culture-en-monikers', 'monikers', NAMES.slice(0, 3).map((p) => ({
      cardId: p.toLowerCase(), type: 'monikers', phrase: p,
    })));
    await openAndStart(page, three);
    await tapOnce(page, button(page, /correct/i));
    await tapOnce(page, button(page, /correct/i));
    await tapTwice(page, button(page, /correct/i));
    await settle(page);
    await expect(page.getByRole('heading', { name: 'Round 1 Complete!' })).toBeVisible();
    // Double tap Start round 2: the first card of round 2 must be seen.
    await tapTwice(page, button(page, /start round 2/i));
    await settle(page);
    await expect(page.getByText('Round 2/3')).toBeVisible();
    await expect(card(page, 'Alpha')).toBeVisible();
  });
});

test.describe('tap guard: Situation', () => {
  test('double tap Solved lands on the end screen and stays', async ({ page }) => {
    await page.goto('/play/sample-en-situation');
    await page.getByRole('button', { name: /start game/i }).click();
    await page.getByTestId('situation-pick-sit-001').click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Keeper: show solution' }).click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: "I'm the keeper, show it" }).click();
    await expect(page.getByTestId('situation-solution')).toBeVisible();
    await page.waitForTimeout(600);
    await tapTwice(page, page.getByRole('button', { name: 'Solved' }));
    await page.waitForTimeout(900);
    await expect(page.getByTestId('situation-end')).toBeVisible();
  });

  test('+1 question can still be tapped quickly', async ({ page }) => {
    await page.goto('/play/sample-en-situation');
    await page.getByRole('button', { name: /start game/i }).click();
    await page.getByTestId('situation-pick-sit-001').click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Keeper: show solution' }).click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: "I'm the keeper, show it" }).click();
    await page.waitForTimeout(600);
    await tapTwice(page, page.getByRole('button', { name: '+1 question' }), 100);
    await expect(page.getByTestId('situation-question-count')).toHaveText('2');
  });
});
