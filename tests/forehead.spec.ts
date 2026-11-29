import { test, expect, type Page } from '@playwright/test';

/**
 * Charades forehead mode: the guesser tilts the phone down for "got it" and
 * up to pass. Chromium has no motion sensors, so the tests dispatch synthetic
 * `devicemotion` events (gravity from a chosen pitch) between steps of the
 * fake page clock. Chromium has no `requestPermission`, so the app uses the
 * non-iOS sign (-1): the raw reading is the reverse of true gravity.
 */

const VERSION = '2026-01-07T00:00:00Z';
const NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta'];

function charades(deckId: string, names = NAMES, language = 'en') {
  return {
    schemaVersion: 1,
    deckId,
    version: VERSION,
    name: 'Forehead charades',
    gameType: 'charades',
    language,
    difficulty: 'easy',
    topics: [],
    nsfw: false,
    cards: names.map((prompt, i) => ({ cardId: `c${i}`, type: 'charades', prompt })),
  };
}

function trivia(deckId: string) {
  return {
    schemaVersion: 1,
    deckId,
    version: VERSION,
    name: 'Trivia',
    gameType: 'trivia',
    language: 'en',
    difficulty: 'easy',
    topics: [],
    nsfw: false,
    cards: [{ cardId: 'q0', type: 'trivia', format: 'open', question: 'Question Alpha?', answerText: 'Answer' }],
  };
}

async function fakeAudio(page: Page) {
  await page.addInitScript(() => {
    class FakeAudio {
      currentTime = 0;
      destination = {};
      state = 'suspended';
      resume() {
        return Promise.resolve();
      }
      createOscillator() {
        return {
          type: '',
          frequency: {
            setValueAtTime(hz: number) {
              (window as unknown as { __tones: number[] }).__tones.push(hz);
            },
          },
          connect() {},
          start() {},
          stop() {},
        };
      }
    }
    (window as unknown as { __tones: number[] }).__tones = [];
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudio;
  });
}

async function open(page: Page, fixture: { deckId: string }) {
  await fakeAudio(page);
  await page.clock.install({ time: new Date('2026-11-29T10:00:00Z') });
  await page.route(`**/decks/${fixture.deckId}.json`, (route) => route.fulfill({ json: fixture }));
  await page.goto(`/play/${fixture.deckId}`);
  await page.clock.runFor(500);
}

const G = 9.81;
type Dir = [number, number];
const UPRIGHT: Dir = [0, -1]; // gravity towards the bottom edge of a portrait phone
const SIDEWAYS: Dir = [-1, 0]; // gravity towards the left edge

/** -1: the browser reports the reverse of gravity (Chromium, Android). +1: iOS, which has requestPermission. */
let SIGN: 1 | -1 = -1;
test.beforeEach(() => {
  SIGN = -1;
});

/** One reading for a phone at `pitch` degrees (positive = screen towards the floor). */
async function reading(page: Page, pitch: number, dir: Dir = UPRIGHT) {
  const rad = (pitch * Math.PI) / 180;
  const x = SIGN * G * Math.cos(rad) * dir[0];
  const y = SIGN * G * Math.cos(rad) * dir[1];
  const z = SIGN * G * Math.sin(rad);
  await page.evaluate(
    ([gx, gy, gz]) =>
      window.dispatchEvent(
        new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: gx, y: gy, z: gz }, interval: 16 }),
      ),
    [x, y, z],
  );
}

/** Hold a pose for `ms` of page time, a reading every `step` ms. */
async function hold(page: Page, pitch: number, ms: number, dir: Dir = UPRIGHT, step = 16) {
  for (let t = 0; t < ms; t += step) {
    await reading(page, pitch, dir);
    await page.clock.runFor(step);
  }
}

/** A tilt: held past the 80 ms hold time, then back to rest so the next one can score. */
async function tilt(page: Page, direction: 'down' | 'up') {
  await hold(page, direction === 'down' ? 60 : -45, 160);
}
async function settle(page: Page) {
  await hold(page, 0, 400, UPRIGHT, 40);
}
const tiltDown = async (page: Page) => {
  await tilt(page, 'down');
  await settle(page);
};

const btn = (page: Page, name: RegExp) => page.getByRole('button', { name });
const tap = async (page: Page, name: RegExp) => {
  await page.clock.runFor(450);
  await btn(page, name).click();
};
const text = (page: Page, value: string) => page.getByText(value, { exact: true });
const foreheadSwitch = (page: Page, name = /forehead mode/i) => page.getByRole('switch', { name });
const teamSwitch = (page: Page) => page.getByRole('switch', { name: /two teams/i });
const turnLength = (page: Page, name = /turn length/i) => page.getByRole('radiogroup', { name });
const frame = (page: Page) => page.getByTestId('turned-frame');

const startGame = (page: Page) => tap(page, /^start game$/i);
const startTurn = (page: Page) => tap(page, /^start turn$/i);

/** Rest still (readings arrive, the countdown runs) until the turn is running. */
async function toRunning(page: Page) {
  const running = page.locator('[data-testid="forehead-turn"][data-phase="running"]');
  for (let i = 0; i < 24 && (await running.count()) === 0; i++) await hold(page, 0, 500, UPRIGHT, 50);
  await expect(running).toBeVisible();
}

/** Start the turn, rest still through the countdown, and land on the first card. */
async function beginTurn(page: Page) {
  await startTurn(page);
  await toRunning(page);
}

test.use({ viewport: { width: 390, height: 844 } });

test.describe('forehead mode', () => {
  test('the switch is not offered for other games', async ({ page }) => {
    await open(page, trivia('general-knowledge-en-trivia'));
    await expect(page.getByRole('switch', { name: /shuffle/i })).toBeVisible();
    await expect(foreheadSwitch(page)).toHaveCount(0);
  });

  test('the switch is offered for Charades and shows the turn length without teams', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await expect(foreheadSwitch(page)).toBeVisible();
    await expect(foreheadSwitch(page)).not.toBeChecked();
    await expect(turnLength(page)).toHaveCount(0);

    await foreheadSwitch(page).click();
    await expect(turnLength(page)).toBeVisible();
    await expect(turnLength(page).getByRole('radio', { name: 'Auto · 90s' })).toBeChecked();
    await expect(teamSwitch(page)).not.toBeChecked();

    await foreheadSwitch(page).click();
    await expect(turnLength(page)).toHaveCount(0);
  });

  test('cover, countdown, tilt down scores, tilt up passes, time is up shows the summary', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await foreheadSwitch(page).click();
    await turnLength(page).getByRole('radio', { name: '30s' }).click();
    await startGame(page);

    // Cover: no team name, the card is hidden, the chrome (exit, restart) is there.
    const cover = page.getByTestId('turn-cover');
    await expect(cover).toContainText('Forehead mode');
    await expect(cover).not.toContainText('Team');
    await expect(text(page, 'Alpha')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /exit/i })).toBeVisible();

    // Waiting for the first reading (and motion access): the chrome is still there.
    await startTurn(page);
    await expect(page.getByTestId('forehead-waiting')).toContainText('Waiting for motion access');
    await expect(page.getByRole('link', { name: /exit/i })).toBeVisible();

    // Readings arrive: countdown with instruction and number, chrome hidden, no card yet.
    await hold(page, 0, 100, UPRIGHT, 20);
    await expect(page.getByTestId('forehead-countdown')).toContainText('Phone on your forehead');
    await expect(page.getByRole('link', { name: /exit/i })).toBeHidden();
    await expect(text(page, 'Alpha')).toHaveCount(0);
    await toRunning(page);

    // Running: the card, the timer, no chrome.
    await expect(page.getByTestId('forehead-turn')).toHaveAttribute('data-phase', 'running');
    await expect(text(page, 'Alpha')).toBeVisible();
    await expect(page.getByText(/^(30|29)s$/)).toBeVisible();
    await expect(page.getByRole('link', { name: /exit/i })).toBeHidden();
    await expect(page.getByTestId('forehead-fallback')).toHaveCount(0);

    // Tilt down: got it, green flash, high beep, next card.
    await tilt(page, 'down');
    await expect(page.getByTestId('tilt-flash')).toHaveAttribute('data-outcome', 'gotIt');
    expect(await page.evaluate(() => (window as unknown as { __tones: number[] }).__tones.at(-1))).toBe(880);
    await expect(text(page, 'Bravo')).toBeVisible();
    await settle(page);

    // Tilt up: pass, amber flash, low beep, next card.
    await tilt(page, 'up');
    await expect(page.getByTestId('tilt-flash')).toHaveAttribute('data-outcome', 'pass');
    expect(await page.evaluate(() => (window as unknown as { __tones: number[] }).__tones.at(-1))).toBe(330);
    await expect(text(page, 'Charlie')).toBeVisible();
    await settle(page);

    // Small head movements while talking score nothing.
    await hold(page, 12, 600, UPRIGHT, 40);
    await hold(page, -10, 600, UPRIGHT, 40);
    await expect(text(page, 'Charlie')).toBeVisible();

    // Time's up: the summary lists the two scored cards, not the one in hand.
    await page.clock.runFor(30_000);
    const summary = page.getByTestId('turn-summary');
    await expect(summary).toContainText("Time's up");
    await expect(summary.getByTestId('summary-card')).toHaveCount(2);
    const row = (name: string) => summary.getByTestId('summary-card').filter({ hasText: name });
    await expect(row('Alpha').getByRole('button', { name: 'Got it' })).toHaveAttribute('aria-pressed', 'true');
    await expect(row('Bravo').getByRole('button', { name: 'Pass' })).toHaveAttribute('aria-pressed', 'true');
    await expect(text(page, 'Charlie')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /exit/i })).toBeVisible();

    // Putting the phone down now scores nothing.
    await hold(page, 85, 400);
    await expect(summary.getByTestId('summary-card')).toHaveCount(2);

    // Done: back to the cover for the next player.
    await tap(page, /^done$/i);
    await expect(page.getByTestId('turn-cover')).toContainText('Forehead mode');
  });

  test('teams: correcting a card in the summary changes the final score', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await teamSwitch(page).click();
    await foreheadSwitch(page).click();
    await turnLength(page).getByRole('radio', { name: '30s' }).click();
    await startGame(page);

    const cover = page.getByTestId('turn-cover');
    await expect(cover).toContainText('Team A');
    await beginTurn(page);
    await expect(page.getByTestId('team-chip')).toHaveText('Team A');
    await tiltDown(page); // Alpha, got it
    await tiltDown(page); // Bravo, got it (a stray movement, as it turns out)
    await expect(text(page, 'Charlie')).toBeVisible();

    await page.clock.runFor(30_000);
    const summary = page.getByTestId('turn-summary');
    await expect(summary.getByTestId('summary-score')).toContainText('Team A 2 · Team B 0');

    // The group corrects Bravo to pass: Team A drops to 1 and Bravo is back in the pile.
    await page.clock.runFor(450);
    await summary
      .getByTestId('summary-card')
      .filter({ hasText: 'Bravo' })
      .getByRole('button', { name: 'Pass' })
      .click();
    await expect(summary.getByTestId('summary-score')).toContainText('Team A 1 · Team B 0');

    await tap(page, /^done$/i);
    await expect(cover).toContainText('Team B');
    await beginTurn(page);
    await expect(page.getByTestId('team-chip')).toHaveText('Team B');

    // Delta, Charlie (recycled when time ran out) and Bravo (corrected): all of Team B's.
    await tiltDown(page);
    await tiltDown(page);
    await tiltDown(page);

    await expect(page.getByRole('heading', { name: 'Team B wins!' })).toBeVisible();
    const board = page.getByTestId('scoreboard');
    await expect(board).toContainText('Team A — 1');
    await expect(board).toContainText('Team B — 3');
  });

  test('the word turns to read upright when the phone is held sideways, and stays put through a brief wobble', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await foreheadSwitch(page).click();
    await startGame(page);
    await beginTurn(page);
    await expect(frame(page)).toHaveAttribute('data-rotation', '0');

    // A flicker of sideways does not turn the card.
    await hold(page, 0, 150, SIDEWAYS, 40);
    await hold(page, 0, 500, UPRIGHT, 40);
    await expect(frame(page)).toHaveAttribute('data-rotation', '0');

    // Held sideways it does, and the turned frame is as wide as the screen is tall.
    await hold(page, 0, 500, SIDEWAYS, 40);
    await expect(frame(page)).toHaveAttribute('data-rotation', '90');
    // Once the quarter turn has finished (a real-time CSS transition), the turned frame fills the screen
    // as a portrait rectangle: sideways inside, so the card is laid out as a landscape card.
    await expect
      .poll(async () => (await frame(page).boundingBox())?.width ?? 0, { timeout: 3000 })
      .toBeLessThanOrEqual(390);
    await expect(text(page, 'Alpha')).toBeVisible();

    // And back.
    await hold(page, 0, 500, UPRIGHT, 40);
    await expect(frame(page)).toHaveAttribute('data-rotation', '0');
  });

  test('without any motion readings the turn falls back to the buttons, with a notice', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await foreheadSwitch(page).click();
    await startGame(page);
    await startTurn(page);
    await expect(page.getByTestId('forehead-waiting')).toBeVisible();

    await page.clock.runFor(1100);
    await expect(page.getByTestId('forehead-fallback')).toContainText("Tilt isn't available");
    await expect(text(page, 'Alpha')).toBeVisible();
    await expect(page.getByRole('link', { name: /exit/i })).toBeVisible();

    await tap(page, /got it/i);
    await expect(text(page, 'Bravo')).toBeVisible();
    await tap(page, /^pass$/i);
    await expect(text(page, 'Charlie')).toBeVisible();

    await page.clock.runFor(90_000);
    const summary = page.getByTestId('turn-summary');
    await expect(summary.getByTestId('summary-card')).toHaveCount(2);
  });

  test('pause stops the clock; resume counts down again and carries on', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await foreheadSwitch(page).click();
    await turnLength(page).getByRole('radio', { name: '30s' }).click();
    await startGame(page);
    await beginTurn(page);

    await hold(page, 0, 5000, UPRIGHT, 100);
    await expect(page.getByText(/^(25|24|23)s$/)).toBeVisible();
    await tap(page, /^pause$/i);
    await expect(page.getByTestId('forehead-paused')).toBeVisible();
    await expect(page.getByTestId('forehead-paused-time')).toContainText(/2\ds/);
    await page.clock.runFor(60_000);
    await expect(page.getByTestId('forehead-paused')).toBeVisible();
    await expect(page.getByTestId('forehead-paused-time')).toContainText(/2\ds/);

    await tap(page, /^resume$/i);
    await expect(page.getByTestId('forehead-waiting')).toBeVisible();
    await hold(page, 0, 100, UPRIGHT, 20);
    await expect(page.getByTestId('forehead-countdown')).toBeVisible();
    await toRunning(page);
    await expect(page.getByText(/^(2\d)s$/)).toBeVisible();
    await tiltDown(page);
    await expect(text(page, 'Bravo')).toBeVisible();
  });

  test('a reload mid-turn comes back to the cover with scores and cards kept', async ({ page }) => {
    const fixture = charades('animals-en-charades');
    await open(page, fixture);
    await teamSwitch(page).click();
    await foreheadSwitch(page).click();
    await startGame(page);
    await beginTurn(page);
    await tiltDown(page);
    await expect(text(page, 'Bravo')).toBeVisible();

    await page.reload();
    await page.clock.runFor(500);
    await expect(page.getByTestId('turn-cover')).toContainText('Team A');
    await expect(text(page, 'Bravo')).toHaveCount(0);

    await beginTurn(page);
    await expect(text(page, 'Bravo')).toBeVisible();
    await tiltDown(page);
    await tiltDown(page);
    await tiltDown(page);
    await expect(page.getByRole('heading', { name: 'Team A wins!' })).toBeVisible();
    await expect(page.getByTestId('scoreboard')).toContainText('Team A — 4');
  });

  test('restart keeps forehead mode and the turn length on the start screen', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await foreheadSwitch(page).click();
    await turnLength(page).getByRole('radio', { name: '60s' }).click();
    await startGame(page);
    await page.clock.runFor(450);
    await page.getByRole('button', { name: 'Restart', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restart' }).click();

    await expect(btn(page, /^start game$/i)).toBeVisible();
    await expect(foreheadSwitch(page)).toBeChecked();
    await expect(turnLength(page).getByRole('radio', { name: '60s' })).toBeChecked();
  });

  test('plain Charades with teams is unchanged: buttons, no tilt screens', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await teamSwitch(page).click();
    await startGame(page);
    await startTurn(page);
    await expect(text(page, 'Alpha')).toBeVisible();
    await expect(btn(page, /got it/i)).toBeVisible();
    await expect(page.getByTestId('forehead-turn')).toHaveCount(0);
    await expect(page.getByTestId('forehead-countdown')).toHaveCount(0);
  });

  test('a Spanish deck plays forehead mode in Spanish', async ({ page }) => {
    await open(page, charades('animals-es-charades', ['Alfa', 'Bravo', 'Charlie'], 'es'));
    await foreheadSwitch(page, /modo frente/i).click();
    await expect(turnLength(page, /duración del turno/i)).toBeVisible();
    await tap(page, /^empezar partida$/i);
    await expect(page.getByTestId('turn-cover')).toContainText('Modo frente');
    await tap(page, /^empezar turno$/i);
    await expect(page.getByTestId('forehead-waiting')).toContainText('Esperando acceso al movimiento');
    await hold(page, 0, 100, UPRIGHT, 20);
    await expect(page.getByTestId('forehead-countdown')).toContainText('Teléfono en la frente');
    await page.clock.runFor(5000);
    await expect(page.getByTestId('forehead-fallback')).toContainText('La inclinación no está disponible');
  });
  test('a slow motion-access prompt does not eat the countdown: tilts score after the grant (iOS path)', async ({ page }) => {
    // iOS: requestPermission exists, reports gravity itself (sign +1), and the prompt takes 4 s to answer.
    await page.addInitScript(() => {
      (DeviceMotionEvent as unknown as { requestPermission: () => Promise<string> }).requestPermission = () =>
        new Promise((resolve) => setTimeout(() => resolve('granted'), 4000));
    });
    SIGN = 1;
    await open(page, charades('animals-en-charades'));
    await foreheadSwitch(page).click();
    await startGame(page);
    await startTurn(page);

    // Still waiting after the time the countdown would have taken, and no fallback.
    await expect(page.getByTestId('forehead-waiting')).toBeVisible();
    await page.clock.runFor(3500);
    await expect(page.getByTestId('forehead-waiting')).toBeVisible();
    await page.clock.runFor(600); // the prompt is answered at 4 s; the sensor window has only just opened
    await expect(page.getByTestId('forehead-fallback')).toHaveCount(0);

    // Granted: readings start, the countdown runs, tilts score.
    await toRunning(page);
    await expect(page.getByTestId('forehead-fallback')).toHaveCount(0);
    await tiltDown(page);
    await expect(text(page, 'Bravo')).toBeVisible();
  });

  test('a refused motion prompt falls back to the buttons', async ({ page }) => {
    await page.addInitScript(() => {
      (DeviceMotionEvent as unknown as { requestPermission: () => Promise<string> }).requestPermission = () =>
        Promise.resolve('denied');
    });
    await open(page, charades('animals-en-charades'));
    await foreheadSwitch(page).click();
    await startGame(page);
    await startTurn(page);
    await expect(page.getByTestId('forehead-fallback')).toBeVisible();
    await tap(page, /got it/i);
    await expect(text(page, 'Bravo')).toBeVisible();
  });

  test('a calibration with too few readings falls back to the buttons instead of ignoring every tilt', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await foreheadSwitch(page).click();
    await startGame(page);
    await startTurn(page);
    // A handful of readings end the wait, then the sensor goes quiet.
    await hold(page, 0, 100, UPRIGHT, 20);
    await expect(page.getByTestId('forehead-countdown')).toBeVisible();
    await page.clock.runFor(4500);
    await expect(page.getByTestId('forehead-fallback')).toBeVisible();
    await expect(page.getByRole('link', { name: /exit/i })).toBeVisible();
    await tap(page, /got it/i);
    await expect(text(page, 'Bravo')).toBeVisible();
  });

  test('the fallback turn has a Pause button, and the paused screen shows the time left', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await foreheadSwitch(page).click();
    await turnLength(page).getByRole('radio', { name: '30s' }).click();
    await startGame(page);
    await startTurn(page);
    await page.clock.runFor(1100);
    await expect(page.getByTestId('forehead-fallback')).toBeVisible();

    await page.clock.runFor(4000);
    await tap(page, /^pause$/i);
    await expect(page.getByTestId('forehead-paused')).toBeVisible();
    await expect(page.getByTestId('forehead-paused-time')).toContainText(/2\ds/);
    await page.clock.runFor(60_000);
    await expect(page.getByTestId('forehead-paused-time')).toContainText(/2\ds/);

    await tap(page, /^resume$/i);
    await expect(page.getByTestId('forehead-fallback')).toBeVisible();
    await tap(page, /got it/i);
    await expect(text(page, 'Bravo')).toBeVisible();
  });

  test('the deck running out mid-turn ends the game: scoreboard with teams, plain finish without', async ({ page }) => {
    await open(page, charades('animals-en-charades', ['Alpha', 'Bravo']));
    await teamSwitch(page).click();
    await foreheadSwitch(page).click();
    await startGame(page);
    await beginTurn(page);
    await tiltDown(page);
    await tiltDown(page);
    await expect(page.getByRole('heading', { name: 'Team A wins!' })).toBeVisible();
    await expect(page.getByTestId('scoreboard')).toContainText('Team A — 2');
    await expect(page.getByTestId('scoreboard')).toContainText('Team B — 0');
  });

  test('the deck running out mid-turn without teams shows the usual completion screen', async ({ page }) => {
    await open(page, charades('animals-en-charades', ['Alpha', 'Bravo']));
    await foreheadSwitch(page).click();
    await startGame(page);
    await beginTurn(page);
    await tiltDown(page);
    await tiltDown(page);
    await expect(btn(page, /play again/i)).toBeVisible();
    await expect(page.getByTestId('scoreboard')).toHaveCount(0);
  });

  test('reduced motion still scores tilts, with the flash toned down', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, charades('animals-en-charades'));
    await foreheadSwitch(page).click();
    await startGame(page);
    await beginTurn(page);
    await tilt(page, 'down');
    await expect(page.getByTestId('tilt-flash')).toHaveAttribute('data-outcome', 'gotIt');
    await expect(text(page, 'Bravo')).toBeVisible();
    await settle(page);
    await tiltDown(page);
    await expect(text(page, 'Charlie')).toBeVisible();
  });

  test('at 375 px the rotated word fits inside the turned card, longest word included', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, charades('animals-en-charades', ['Dancing in the rain', 'Bravo']));
    await foreheadSwitch(page).click();
    await startGame(page);
    await beginTurn(page);
    await hold(page, 0, 700, SIDEWAYS, 40);
    await expect(frame(page)).toHaveAttribute('data-rotation', '90');

    const word = page.getByText('Dancing in the rain', { exact: true });
    const fits = async () => {
      const w = await word.boundingBox();
      const card = await page.getByTestId('forehead-card').boundingBox();
      if (!w || !card) return false;
      const inside = (outer: { x: number; y: number; width: number; height: number }) =>
        w.x >= outer.x - 1 &&
        w.y >= outer.y - 1 &&
        w.x + w.width <= outer.x + outer.width + 1 &&
        w.y + w.height <= outer.y + outer.height + 1;
      return inside(card) && inside({ x: 0, y: 0, width: 375, height: 667 });
    };
    // The quarter turn and the resize of the word are real-time; wait for them to settle.
    await expect.poll(fits, { timeout: 4000 }).toBe(true);
  });
});
