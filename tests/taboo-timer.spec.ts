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
    const w = window as unknown as { __beeps: number; __ctx: number; __resumed: number };
    w.__beeps = 0;
    w.__ctx = 0;
    w.__resumed = 0;
    class FakeAudio {
      currentTime = 0;
      destination = {};
      state = 'suspended';
      constructor() {
        w.__ctx += 1;
      }
      resume() {
        w.__resumed += 1;
        return Promise.resolve();
      }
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

const audio = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __ctx: number; __resumed: number };
    return { ctx: w.__ctx, resumed: w.__resumed };
  });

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

  test('TAB-22: an alert tap right at expiry does not start the next turn', async ({ page }) => {
    await open(page);
    await startTimer(page);
    await page.clock.runFor(59_900);
    const box = (await btn(page, /taboo word said/i).boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.click(x, y);
    await page.clock.runFor(150);
    await expect(page.getByRole('status')).toHaveText(/time's up/i);
    await page.mouse.click(x, y);
    await page.clock.runFor(100);
    await expect(page.getByRole('status')).toHaveText(/time's up/i);
    await expect(btn(page, /start timer/i)).toHaveCount(0);
    // a deliberate tap later still starts the next turn
    await click(page, /next turn/i);
    await expect(btn(page, /start timer/i)).toBeVisible();
  });

  test('TAB-22: Pass right after an alert tap still passes', async ({ page }) => {
    await open(page);
    await startTimer(page);
    await page.clock.runFor(1000);
    await btn(page, /taboo word said/i).click();
    await page.clock.runFor(100);
    await btn(page, /^pass$/i).click();
    await expect(card(page, 'Bravo')).toBeVisible();
    expect(await beeps(page)).toBe(1);
  });

  test('TAB-22: rapid alert taps all beep', async ({ page }) => {
    await open(page);
    await startTimer(page);
    await page.clock.runFor(1000);
    for (let i = 0; i < 3; i++) {
      await btn(page, /taboo word said/i).click();
      await page.clock.runFor(50);
    }
    expect(await beeps(page)).toBe(3);
  });

  test('TAB-23: time is up beeps exactly once when two ticks land after the deadline', async ({ page }) => {
    await open(page);
    await startTimer(page);
    await page.clock.fastForward(61_000);
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.runFor(1000);
    await expect(page.getByRole('status')).toHaveText(/time's up/i);
    expect(await beeps(page)).toBe(1);
  });

  test('TAB-24: Start timer creates and resumes the audio context (user gesture)', async ({ page }) => {
    await open(page);
    expect((await audio(page)).ctx).toBe(0);
    await startTimer(page);
    const a = await audio(page);
    expect(a.ctx).toBe(1);
    expect(a.resumed).toBeGreaterThanOrEqual(1);
  });
});
