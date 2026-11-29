# Plan: two teams, scores and a turn timer (QA batch 2)

**Goal:** Charades, Taboo and Monikers can be played as two teams with a timed turn; the score is shown once, at the end of the game. Playing without teams stays exactly as it is today.

Branch `feat/scores-teams-turn-timer` off `main` (`de46b84`, after #62). Worktree `.claude/worktrees/feat-scores-teams-turn-timer`.

## Decisions (2026-11-29)

| # | Question | Decision | By |
|---|---|---|---|
| 1 | Teams | Always two, fixed names "Team A" / "Team B" (no name editing) | Claude (asked to decide, keep it simple) |
| 2 | Which games score | Charades, Taboo, Monikers only | Kristian |
| 3 | Score display | Only at the end of the game (completion screen). During play the header names the team whose turn it is, no score | Kristian |
| 4 | Turn length | Start-screen setting: Auto, 30 s, 60 s, 90 s. Auto = the game's default (Charades 90, Taboo 60, Monikers 60) | Kristian ("setting, auto default") |
| 5 | Taboo slip | No point penalty and no new button: the alert stays a beep, the team passes the card | Claude |
| 6 | Monikers | Scores carry across all three rounds | Kristian |

Further calls made to keep it small:
- Teams are opt-in with one start-screen switch ("Play in two teams"), shown only for the three games. Off = today's behaviour; the turn-length row appears only when the switch is on.
- A team scores one point per correct card (Got it / Correct). Passing scores nothing.
- Time's up ends the turn at once: the card is covered and the next team's cover appears ("Time's up · Team B · Start turn"). The card in hand goes back into the pile (Charades/Taboo recycle it, Monikers already does).
- Monikers: the hourglass still ends a turn early. Finishing a round ends the turn; the other team starts the next round.
- The clock deadline is not saved: a reload mid-turn comes back to the cover for the same team (scores and cards are saved).

## Shape

- `GAMES[type].turnSeconds?: number` marks a game that supports teams and gives the Auto length.
- `BaseSessionState.teams?: { scores: [number, number]; active: 0 | 1; turnSeconds: number }`. Optional, so old saves load unchanged; no schema bump.
- `StartOptions.teams?: { turnSeconds: number }` → `createBaseSession` sets `teams`.
- Standard stack: `next` adds a point when `teams` is set; new `endTurn` action switches team and recycles the current card. Monikers: `correct` adds a point, `endTurn` and `nextRound` switch team.
- `src/hooks/use-turn-clock.ts`: deadline clock + beep (extracted from the Taboo view). `TurnCover` and `TurnTimerBar` components in `src/components/play/`.
- PlayScreen: start-screen switch + length picker, team chip in the header, scoreboard on the completion screen (generic: reads `session.teams`, never the game type).

## Milestones

- [x] M1 Logic + unit tests (types, reducers, scoring, team switch)
- [ ] M2 Turn clock hook + cover + bar; Taboo view uses the hook (existing Taboo spec stays green)
- [ ] M3 Start-screen options, team-mode views for the three games, header chip, scoreboard, en/es strings
- [ ] M4 Playwright spec `tests/teams.spec.ts`; full local gate; screenshots at 375/390
- [ ] M5 simplify, review, PR, CI green

Gate: `bun run lint && bunx tsc --noEmit && bun run test:unit && bunx playwright test --project=chromium`.

Resume: `Read docs/plans/2026-11-29-teams-scores-turn-timer.md in the worktree and continue from the first unchecked milestone.`
