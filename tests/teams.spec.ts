import { test, expect, type Page } from '@playwright/test';

/**
 * Two-team play (Charades, Taboo, Monikers): a cover hides the card until the
 * team up taps Start turn, the turn clock hands over at zero, points go to the
 * team whose turn it is, and the finished game shows a scoreboard. The clock
 * is driven with page.clock, so nothing here really waits.
 */

const VERSION = '2026-01-07T00:00:00Z';

function deck(deckId: string, gameType: string, cards: object[], language = 'en') {
  return {
    schemaVersion: 1,
    deckId,
    version: VERSION,
    name: `Teams ${gameType}`,
    gameType,
    language,
    difficulty: 'easy',
    topics: [],
    nsfw: false,
    cards,
  };
}

const NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta'];
const charades = (id: string, names = NAMES, language = 'en') =>
  deck(id, 'charades', names.map((prompt, i) => ({ cardId: `c${i}`, type: 'charades', prompt })), language);
const taboo = (id: string, names = NAMES) =>
  deck(
    id,
    'taboo',
    names.map((target, i) => ({
      cardId: `t${i}`,
      type: 'taboo',
      target,
      forbidden: ['w1', 'w2', 'w3', 'w4', 'w5'],
    })),
  );
const monikers = (id: string, names = ['Alpha', 'Bravo']) =>
  deck(id, 'monikers', names.map((phrase, i) => ({ cardId: `m${i}`, type: 'monikers', phrase })));
const trivia = (id: string) =>
  deck(id, 'trivia', [
    { cardId: 'q0', type: 'trivia', format: 'open', question: 'Question Alpha?', answerText: 'Answer Alpha' },
    { cardId: 'q1', type: 'trivia', format: 'open', question: 'Question Bravo?', answerText: 'Answer Bravo' },
  ]);

/** Count oscillators the page starts, so Web Audio never needs a real device. */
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
        return { type: '', frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} };
      }
    }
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

const btn = (page: Page, name: RegExp) => page.getByRole('button', { name });
/** Tap after the 400 ms tap guard has let go of the previous tap. */
const tap = async (page: Page, name: RegExp) => {
  await page.clock.runFor(450);
  await btn(page, name).click();
};
const text = (page: Page, value: string) => page.getByText(value, { exact: true });
const cover = (page: Page) => page.getByTestId('turn-cover');
const chip = (page: Page) => page.getByTestId('team-chip');
const teamSwitch = (page: Page, name = /two teams/i) => page.getByRole('switch', { name });
const turnLength = (page: Page, name = /turn length/i) => page.getByRole('radiogroup', { name });

const start = (page: Page) => tap(page, /^start game$/i);
const startTurn = (page: Page) => tap(page, /^start turn$/i);
const gotIt = (page: Page) => tap(page, /got it/i);
const correct = (page: Page) => tap(page, /^correct/i);

test.use({ viewport: { width: 390, height: 844 } });

test.describe('two-team play', () => {
  test('the switch is offered for Charades, Taboo and Monikers, not for Trivia', async ({ page }) => {
    const fixture = trivia('general-knowledge-en-trivia');
    await open(page, fixture);
    await expect(page.getByRole('switch', { name: /shuffle/i })).toBeVisible();
    await expect(teamSwitch(page)).toHaveCount(0);
  });

  test('Charades, Auto turn: cover, timed turn, time is up hands over, Team B wins', async ({ page }) => {
    await open(page, charades('animals-en-charades'));

    // Start screen: turning the switch on reveals the turn length, Auto selected.
    await expect(teamSwitch(page)).toBeVisible();
    await expect(turnLength(page)).toHaveCount(0);
    await teamSwitch(page).click();
    await expect(turnLength(page)).toBeVisible();
    await expect(turnLength(page).getByRole('radio', { name: 'Auto · 90s' })).toBeChecked();

    await start(page);

    // First turn: the cover for Team A hides the card.
    await expect(cover(page)).toContainText('Team A');
    await expect(cover(page)).not.toContainText("Time's up");
    await expect(text(page, 'Alpha')).toHaveCount(0);

    await startTurn(page);
    await expect(cover(page)).toHaveCount(0);
    await expect(text(page, 'Alpha')).toBeVisible();
    await expect(chip(page)).toHaveText('Team A');

    await gotIt(page);
    await expect(text(page, 'Bravo')).toBeVisible();

    // The clock runs out: the cover is back for Team B and the card is hidden.
    await page.clock.runFor(90_000);
    await expect(cover(page)).toContainText("Time's up");
    await expect(cover(page)).toContainText('Team B');
    await expect(text(page, 'Bravo')).toHaveCount(0);

    await startTurn(page);
    await expect(chip(page)).toHaveText('Team B');
    // The card in hand went to the back of the pile, so Team B starts on Charlie.
    await expect(text(page, 'Charlie')).toBeVisible();
    await gotIt(page);
    await gotIt(page);
    await gotIt(page);

    await expect(page.getByRole('heading', { name: 'Team B wins!' })).toBeVisible();
    const board = page.getByTestId('scoreboard');
    await expect(board).toContainText('Team A — 1');
    await expect(board).toContainText('Team B — 3');
  });

  test('Taboo with a 30 s turn: the clock reads 30, expiry hands over, a tie is a tie', async ({ page }) => {
    await open(page, taboo('everyday-words-en-taboo', ['Alpha', 'Bravo']));
    await teamSwitch(page).click();
    await turnLength(page).getByRole('radio', { name: '30s' }).click();
    await expect(turnLength(page).getByRole('radio', { name: '30s' })).toBeChecked();
    await start(page);

    await expect(cover(page)).toContainText('Team A');
    await startTurn(page);
    await expect(page.getByText(/^(30|29)s$/)).toBeVisible();
    await expect(btn(page, /taboo word said/i)).toBeVisible();
    await gotIt(page);
    await expect(btn(page, /taboo word said/i)).toBeVisible();

    await page.clock.runFor(30_000);
    await expect(cover(page)).toContainText("Time's up");
    await expect(cover(page)).toContainText('Team B');
    await expect(text(page, 'Bravo')).toHaveCount(0);

    await startTurn(page);
    await expect(page.getByText(/^(30|29)s$/)).toBeVisible();
    await gotIt(page);

    // One point each.
    await expect(page.getByRole('heading', { name: "It's a tie!" })).toBeVisible();
    const board = page.getByTestId('scoreboard');
    await expect(board).toContainText('Team A — 1');
    await expect(board).toContainText('Team B — 1');
  });

  test('Monikers: the hourglass hands over, rounds alternate who opens, scores carry', async ({ page }) => {
    await open(page, monikers('pop-culture-en-monikers'));
    await teamSwitch(page).click();
    await start(page);

    // Round 1: Team A opens; the cover says how many cards are left.
    await expect(cover(page)).toContainText('Team A');
    await expect(cover(page)).toContainText('2 cards remaining');
    await expect(text(page, 'Alpha')).toHaveCount(0);
    await startTurn(page);
    await expect(text(page, 'Alpha')).toBeVisible();
    await expect(chip(page)).toHaveText('Team A');

    await tap(page, /end turn/i);
    await expect(cover(page)).toContainText('Team B');
    await expect(cover(page)).toContainText('2 cards remaining');
    await startTurn(page);
    await correct(page);
    await correct(page);

    // Round 1 complete after Team B's turn; Team A opens round 2.
    await expect(page.getByRole('heading', { name: 'Round 1 complete!' })).toBeVisible();
    await tap(page, /start round 2/i);
    await expect(cover(page)).toContainText('Team A');
    await expect(cover(page)).toContainText('2 cards remaining');
    await startTurn(page);
    await correct(page);
    await correct(page);

    await expect(page.getByRole('heading', { name: 'Round 2 complete!' })).toBeVisible();
    await tap(page, /start round 3/i);
    await expect(cover(page)).toContainText('Team B');
    await startTurn(page);
    await correct(page);
    await correct(page);

    // B: 2 + 2, A: 2.
    await expect(page.getByRole('heading', { name: 'Team B wins!' })).toBeVisible();
    const board = page.getByTestId('scoreboard');
    await expect(board).toContainText('Team A — 2');
    await expect(board).toContainText('Team B — 4');
  });

  test('without teams nothing changes: card at once, no chip, no scoreboard', async ({ page }) => {
    await open(page, charades('animals-en-charades', ['Alpha', 'Bravo']));
    await expect(teamSwitch(page)).toBeVisible();
    await start(page);
    await expect(text(page, 'Alpha')).toBeVisible();
    await expect(cover(page)).toHaveCount(0);
    await expect(chip(page)).toHaveCount(0);

    await gotIt(page);
    await gotIt(page);
    await expect(page.getByRole('button', { name: /play again/i })).toBeVisible();
    await expect(page.getByTestId('scoreboard')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /wins!|tie/i })).toHaveCount(0);
  });

  test('a reload mid-turn comes back to the cover for the same team, scores kept', async ({ page }) => {
    const fixture = charades('animals-en-charades');
    await open(page, fixture);
    await teamSwitch(page).click();
    await start(page);
    await startTurn(page);
    await gotIt(page);
    await expect(text(page, 'Bravo')).toBeVisible();
    await page.clock.runFor(500);

    await page.reload();
    await page.clock.runFor(500);
    await expect(cover(page)).toContainText('Team A');
    await expect(text(page, 'Bravo')).toHaveCount(0);

    await startTurn(page);
    await expect(chip(page)).toHaveText('Team A');
    await gotIt(page);
    await gotIt(page);
    await gotIt(page);

    // 1 before the reload + 3 after.
    await expect(page.getByRole('heading', { name: 'Team A wins!' })).toBeVisible();
    await expect(page.getByTestId('scoreboard')).toContainText('Team A — 4');
    await expect(page.getByTestId('scoreboard')).toContainText('Team B — 0');
  });

  test('restart keeps the team switch and the turn length on the start screen', async ({ page }) => {
    await open(page, charades('animals-en-charades'));
    await teamSwitch(page).click();
    await turnLength(page).getByRole('radio', { name: '30s' }).click();
    await start(page);
    await startTurn(page);

    await page.clock.runFor(450);
    await page.getByRole('button', { name: 'Restart', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restart' }).click();

    await expect(btn(page, /^start game$/i)).toBeVisible();
    await expect(teamSwitch(page)).toBeChecked();
    await expect(turnLength(page).getByRole('radio', { name: '30s' })).toBeChecked();
  });

  test('the turn clock waits while the restart dialog is open', async ({ page }) => {
    await open(page, taboo('everyday-words-en-taboo', ['Alpha', 'Bravo', 'Charlie']));
    await teamSwitch(page).click();
    await turnLength(page).getByRole('radio', { name: '30s' }).click();
    await start(page);
    await startTurn(page);
    await expect(page.getByText(/^(30|29)s$/)).toBeVisible();

    await page.clock.runFor(10_000);
    await expect(page.getByText(/^(20|19)s$/)).toBeVisible();
    await page.getByRole('button', { name: 'Restart', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();

    // Well past the turn length, with the dialog open.
    await page.clock.runFor(60_000);
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cover(page)).toHaveCount(0);
    await expect(page.getByText(/^(20|19|18)s$/)).toBeVisible();
    await expect(text(page, 'Alpha')).toBeVisible();

    // Then it runs out as usual.
    await page.clock.runFor(21_000);
    await expect(cover(page)).toContainText("Time's up");
    await expect(cover(page)).toContainText('Team B');
  });

  test('Play again keeps Auto selected, and the turn length picker works from the keyboard', async ({ page }) => {
    await open(page, charades('animals-en-charades', ['Alpha', 'Bravo']));
    await teamSwitch(page).click();
    const auto = turnLength(page).getByRole('radio', { name: 'Auto · 90s' });
    await expect(auto).toBeChecked();

    // Roving tabindex: only the selected option is a tab stop; arrows move and select, wrapping.
    await expect(auto).toHaveAttribute('tabindex', '0');
    await expect(turnLength(page).getByRole('radio', { name: '30s' })).toHaveAttribute('tabindex', '-1');
    await auto.focus();
    await page.keyboard.press('ArrowRight');
    await expect(turnLength(page).getByRole('radio', { name: '30s' })).toBeChecked();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(turnLength(page).getByRole('radio', { name: '90s', exact: true })).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(auto).toBeChecked();

    await start(page);
    await startTurn(page);
    await gotIt(page);
    await gotIt(page);
    await tap(page, /play again/i);

    await expect(btn(page, /^start game$/i)).toBeVisible();
    await expect(teamSwitch(page)).toBeChecked();
    await expect(turnLength(page).getByRole('radio', { name: 'Auto · 90s' })).toBeChecked();
  });

  test('a Spanish deck plays in Spanish: Equipo A, Equipo B, scoreboard heading', async ({ page }) => {
    await open(page, charades('animals-es-charades', ['Alfa', 'Bravo', 'Charlie'], 'es'));
    await teamSwitch(page, /dos equipos/i).click();
    await expect(turnLength(page, /duración del turno/i)).toBeVisible();
    await expect(turnLength(page, /duración del turno/i).getByRole('radio', { name: 'Automático · 90s' })).toBeChecked();
    await tap(page, /^empezar partida$/i);

    await expect(cover(page)).toContainText('Equipo A');
    await expect(cover(page)).toContainText('Pasa el teléfono al Equipo A.');
    await tap(page, /^empezar turno$/i);
    await expect(chip(page)).toHaveText('Equipo A');
    await tap(page, /acertada/i);

    await page.clock.runFor(90_000);
    await expect(cover(page)).toContainText('Se acabó el tiempo');
    await expect(cover(page)).toContainText('Equipo B');
    await tap(page, /^empezar turno$/i);
    await tap(page, /acertada/i);
    await tap(page, /acertada/i);

    await expect(page.getByRole('heading', { name: '¡Gana el Equipo B!' })).toBeVisible();
    await expect(page.getByTestId('scoreboard')).toContainText('Equipo A — 1');
    await expect(page.getByTestId('scoreboard')).toContainText('Equipo B — 2');
  });
});
