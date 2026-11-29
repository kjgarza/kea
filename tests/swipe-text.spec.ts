import { test, expect, type Page } from '@playwright/test';
import { pace } from './fixtures/pace';

/**
 * A swipe must work wherever the thumb lands on a card, including over question
 * or description text that scrolls (TRI-13/14). Real touch events via CDP: mouse
 * drags don't go through the browser's touch-action handling.
 */
test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

function fixture(deckId: string, gameType: string, cards: object[]) {
  return {
    schemaVersion: 1, deckId, version: '2026-01-07T00:00:00Z', name: 'Fixture', gameType,
    language: 'en', difficulty: 'easy', topics: [], nsfw: false, cards,
  };
}

async function touchDrag(page: Page, x: number, y: number, dx: number, dy: number) {
  const cdp = await page.context().newCDPSession(page);
  const point = (px: number, py: number) => [{ x: px, y: py }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(x, y) });
  for (let step = 1; step <= 10; step++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(x + (dx * step) / 10, y + (dy * step) / 10) });
    await page.waitForTimeout(20);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function start(page: Page, deckId: string) {
  await page.goto(`/play/${deckId}`);
  await pace(page);
  await page.getByRole('button', { name: /^start game$/i }).click();
  await pace(page);
}

const LONG = 'Which extraordinarily long question has so many words that it cannot possibly fit in the space above the four answers on a small phone, so it overflows and must scroll for the whole sentence to be read by anyone?';

test('trivia: a swipe that starts on the question text changes the card', async ({ page }) => {
  await page.route('**/decks/general-knowledge-en-trivia.json', (route) =>
    route.fulfill({
      json: fixture('general-knowledge-en-trivia', 'trivia', [
        { cardId: 'a', type: 'trivia', format: 'mcq', question: LONG, choices: ['One', 'Two', 'Three', 'Four'], answerIndex: 1, answerText: 'Two' },
        { cardId: 'b', type: 'trivia', format: 'mcq', question: 'Second?', choices: ['One', 'Two', 'Three', 'Four'], answerIndex: 1, answerText: 'Two' },
      ]),
    })
  );
  await start(page, 'general-knowledge-en-trivia');
  const q = page.getByText(LONG, { exact: true });
  const box = (await q.boundingBox())!;
  const y = Math.max(box.y + 20, 130);
  await expect(page.getByText('1 of 2')).toBeVisible();
  await touchDrag(page, 187, y, -170, 0);
  await expect(page.getByText('2 of 2')).toBeVisible();
});

test('trivia: dragging up over a too-tall question still scrolls it', async ({ page }) => {
  await page.route('**/decks/general-knowledge-en-trivia.json', (route) =>
    route.fulfill({
      json: fixture('general-knowledge-en-trivia', 'trivia', [
        { cardId: 'a', type: 'trivia', format: 'mcq', question: LONG.repeat(2), choices: ['One', 'Two', 'Three', 'Four'], answerIndex: 1, answerText: 'Two' },
      ]),
    })
  );
  await start(page, 'general-knowledge-en-trivia');
  const box = page.getByText(LONG.repeat(2), { exact: true }).locator('xpath=..');
  expect(await box.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  expect(await box.evaluate((el) => el.scrollTop)).toBe(0);
  await touchDrag(page, 187, 220, 0, -100);
  await expect.poll(() => box.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
});

test('monikers: a swipe that starts on the description changes the card', async ({ page }) => {
  const description = 'A long description of the figure that goes on and on. '.repeat(12);
  await page.route('**/decks/community-fictional-en-monikers.json', (route) =>
    route.fulfill({
      json: fixture('community-fictional-en-monikers', 'monikers', [
        { cardId: 'a', type: 'monikers', phrase: 'Alpha', description },
        { cardId: 'b', type: 'monikers', phrase: 'Bravo', description },
      ]),
    })
  );
  await start(page, 'community-fictional-en-monikers');
  await expect(page.getByText('Alpha', { exact: true })).toBeVisible();
  const d = (await page.getByText(/A long description/).first().boundingBox())!;
  await touchDrag(page, 187, d.y + 40, -170, 0);
  await expect(page.getByText('Bravo', { exact: true })).toBeVisible();
});
