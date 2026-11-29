import { test, expect, type Page } from '@playwright/test';

/**
 * Taboo has one 60 s clock per turn (TAB-08..14, TAB-20/21). The clock is
 * deadline-based, so these tests drive it with page.clock.
 */

const DECK_ID = 'everyday-words-en-taboo';
const deck = {
  schemaVersion: 1,
  deckId: DECK_ID,
  version: '2026-01-07T00:00:00Z',
  name: 'Timer',
  gameType: 'taboo',
  language: 'en',
  difficulty: 'easy',
  topics: [],
  nsfw: false,
  cards: ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((target, i) => ({
    cardId: `c${i}`,
    type: 'taboo',
    target,
    forbidden: ['w1', 'w2', 'w3', 'w4', 'w5'],
  })),
};

/** Count oscillators the page starts: one per beep. */
async function countBeeps(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __beeps: number };
    w.__beeps = 0;
    class FakeAudio {
      currentTime = 0;
      destination = {};
      createOscillator() {
        w.__beeps += 1;
        return {
          type: '',
          frequency: { setValueAtTime() {} },
          connect() {},
          start() {},
          stop() {},
        };
      }
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudio;
  });
}
const beeps = (page: Page) =>
  page.evaluate(() => (window as unknown as { __beeps: number }).__beeps);

async function open(page: Page) {
  await countBeeps(page);
  await page.clock.install({ time: new Date('2026-11-29T10:00:00Z') });
  await page.route(`**/decks/${DECK_ID}.json`, (route) => route.fulfill({ json: deck }));
  await page.goto(`/play/${DECK_ID}`);
  await page.clock.runFor(500);
  await page.getByRole('button', { name: /^start game$/i }).click();
}

const btn = (page: Page, name: RegExp) => page.getByRole('button', { name });
const card = (page: Page, text: string) => page.getByText(text, { exact: true });
const click = async (page: Page, name: RegExp) => {
  await page.clock.runFor(450);
  await btn(page, name).click();
};
const startTimer = (page: Page) => click(page, /start timer/i);

test.use({ viewport: { width: 390, height: 844 } });

test.describe('taboo turn clock', () => {
  test('TAB-10/11: Got it and Pass keep the same clock running', async ({ page }) => {
    await open(page);
    await startTimer(page);
    await page.clock.runFor(20_000);
    await expect(page.getByText('40s')).toBeVisible();

    await click(page, /got it/i);
    await expect(card(page, 'Bravo')).toBeVisible();
    await expect(btn(page, /taboo word said/i)).toBeVisible();
    await expect(page.getByText(/^(39|38)s$/)).toBeVisible();

    await page.clock.runFor(10_000);
    await click(page, /^pass$/i);
    await expect(card(page, 'Charlie')).toBeVisible();
    await expect(page.getByText(/^(2[8-9])s$/)).toBeVisible();
    await expect(btn(page, /taboo word said/i)).toBeVisible();
  });

  test('TAB-08: time is up shows a message, hides scoring, does not score the card', async ({ page }) => {
    await open(page);
    await startTimer(page);
    await click(page, /got it/i);
    await page.clock.runFor(60_000);
    await expect(page.getByRole('status')).toHaveText(/time's up/i);
    await expect(btn(page, /got it/i)).toHaveCount(0);
    await expect(btn(page, /^pass$/i)).toHaveCount(0);
    await expect(btn(page, /taboo word said/i)).toHaveCount(0);
    await expect(card(page, 'Bravo')).toBeVisible();
    await expect(page.getByText('2 of 4')).toBeVisible();
    expect(await beeps(page)).toBe(1);
  });

  test('TAB-09: a late tap where Got it was neither scores nor restarts the clock', async ({ page }) => {
    await open(page);
    await startTimer(page);
    await page.clock.runFor(1000);
    const box = (await btn(page, /got it/i).boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.clock.runFor(58_900);
    await page.clock.runFor(1100);
    await expect(page.getByRole('status')).toBeVisible();

    await page.mouse.click(x, y);
    await page.clock.runFor(5000);
    await expect(card(page, 'Alpha')).toBeVisible();
    await expect(page.getByText('1 of 4')).toBeVisible();
    await expect(btn(page, /taboo word said/i)).toHaveCount(0);
    await expect(page.getByText('00s')).toBeVisible();
  });

  test('next turn returns to idle with the same card, unscored', async ({ page }) => {
    await open(page);
    await startTimer(page);
    await page.clock.runFor(60_000);
    await click(page, /next turn/i);
    await expect(btn(page, /start timer/i)).toBeVisible();
    await expect(page.getByText('60s')).toBeVisible();
    await expect(card(page, 'Alpha')).toBeVisible();
    await expect(page.getByText('1 of 4')).toBeVisible();
    // and a new turn runs a full minute again
    await startTimer(page);
    await page.clock.runFor(30_000);
    await expect(page.getByText(/^(29|30)s$/)).toBeVisible();
  });

  test('TAB-12: a suspended page shows the real remaining time', async ({ page }) => {
    await open(page);
    await startTimer(page);
    await page.clock.runFor(5000);
    await expect(page.getByText(/^(55|56)s$/)).toBeVisible();
    await page.clock.fastForward(45_000);
    await page.clock.runFor(300);
    await expect(page.getByText(/^(10|09|11)s$/)).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0);
  });

  test('TAB-14: restart mid-turn leaves no clock or beep in the new game', async ({ page }) => {
    await open(page);
    await startTimer(page);
    await page.clock.runFor(10_000);
    await page.clock.runFor(450);
    await btn(page, /restart/i).first().click();
    await page.getByRole('button', { name: /^restart$/i }).last().click();
    await page.clock.runFor(450);
    await page.getByRole('button', { name: /^start game$/i }).click();
    await expect(card(page, 'Alpha')).toBeVisible();
    await expect(btn(page, /start timer/i)).toBeVisible();
    await expect(page.getByText('60s')).toBeVisible();
    await page.clock.runFor(70_000);
    await expect(page.getByText('60s')).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0);
    expect(await beeps(page)).toBe(0);
  });
});
