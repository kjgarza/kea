"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { GameMark } from "@/components/game/game-mark";
import { LocaleSwitch } from "@/components/i18n/locale-switch";
import { ActionButton } from "./action-bar";
import { allowAction } from "@/lib/ui/tap-guard";
import { deckDepthShadow, fitType } from "@/lib/ui/fit-type";
import { useGameState } from "@/hooks/use-game-state";
import { TurnPauseContext } from "@/hooks/use-turn-clock";
import { PlayChromeContext } from "./play-chrome";
import { useLocale, type TranslateFn } from "@/lib/i18n";
import { GAMES } from "@/types/game";
import {
  supportsTeams,
  turnSecondsFor,
  winningTeam,
  TURN_LENGTH_CHOICES,
  type TurnLengthChoice,
} from "@/lib/game/modules/teams";
import { supportsForehead } from "@/lib/game/modules/forehead";
import type { ForeheadState, TeamsState } from "@/types/session";
import type { Deck } from "@/types/deck";
import type { AnyGameModule } from "@/lib/game/modules/types";
import { DeckCredits } from "@/components/credits/source-credit";

interface PlayScreenProps {
  deckId: string;
}

/**
 * Shared play-screen chrome: loading/error states, start screen, header
 * (exit, title, restart), restart dialog and the completion screen. The
 * in-game body is the deck's module `PlayView` (see
 * src/lib/game/modules/registry.ts).
 */
export function PlayScreen({ deckId }: PlayScreenProps) {
  const {
    deck,
    gameModule,
    session,
    currentCard,
    savedSession,
    isLoading,
    error,
    isNotFound,
    isComplete,
    hasSavedSession,
    showResumeCover,
    startGame,
    resumeGame,
    dismissResumeCover,
    dispatch,
    handleRestart,
  } = useGameState(deckId);

  const [showRestartDialog, setShowRestartDialog] = useState(false);
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const [teamsEnabled, setTeamsEnabled] = useState(false);
  const [foreheadEnabled, setForeheadEnabled] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);
  const [turnChoice, setTurnChoice] = useState<TurnLengthChoice>("auto");
  const { locale, t } = useLocale(deck?.language);

  // After a reload the start screen matches the saved game's switches (once, when it loads).
  const [seeded, setSeeded] = useState(false);
  if (!seeded && !isLoading) {
    setSeeded(true);
    if (savedSession) {
      setShuffleEnabled(savedSession.shuffleEnabled);
      setTeamsEnabled(Boolean(savedSession.teams));
      setForeheadEnabled(Boolean(savedSession.forehead));
      const timed = savedSession.teams ?? savedSession.forehead;
      if (timed) setTurnChoice(turnChoiceOf(timed));
    }
  }

  // Restart and Play again return to the start screen with the switches where the
  // finished game had them. The turn choice is already in state, so Auto stays Auto.
  const restart = () => {
    setShuffleEnabled(session?.shuffleEnabled ?? false);
    setTeamsEnabled(Boolean(session?.teams));
    setForeheadEnabled(Boolean(session?.forehead));
    handleRestart();
  };

  // Keep <html lang> in step with the UI language while on this screen.
  useEffect(() => {
    const previous = document.documentElement.lang;
    document.documentElement.lang = locale;
    return () => {
      document.documentElement.lang = previous;
    };
  }, [locale]);

  // Loading state
  if (isLoading) {
    return (
      <div className="on-table pt-safe flex h-dvh flex-col">
        <div className="h-14 shrink-0" />
        <div className="min-h-0 flex-1 px-4 pb-2">
          <Skeleton className="h-full rounded-[1.75rem]" />
        </div>
        <div className="pb-safe-3 flex gap-2.5 px-4 pt-3">
          <Skeleton className="h-16 flex-1 rounded-2xl" />
          <Skeleton className="h-16 flex-[1.7] rounded-2xl" />
        </div>
      </div>
    );
  }

  // Error state
  if (error || isNotFound || !deck || !gameModule) {
    return (
      <div className="on-table feathers pt-safe pb-safe-5 flex min-h-dvh flex-col justify-between px-5">
        <div className="pt-16">
          <h1 className="display-type text-[3.5rem] text-flash [--type-width:84%]">
            {isNotFound ? t("play.error.notFoundTitle") : t("play.error.title")}
          </h1>
          <p className="mt-4 text-xl font-bold">
            {isNotFound ? t("play.error.notFoundBody") : t("play.error.body")}
          </p>
        </div>
        <Button asChild size="lg" className="w-full">
          <Link href="/">{t("common.backToHome")}</Link>
        </Button>
      </div>
    );
  }

  // Pre-game: start/resume screen
  if (!session) {
    return (
      <StartScreen
        deck={deck}
        hasSavedSession={hasSavedSession}
        shuffleEnabled={shuffleEnabled}
        onShuffleChange={setShuffleEnabled}
        teamsEnabled={teamsEnabled}
        onTeamsChange={setTeamsEnabled}
        foreheadEnabled={foreheadEnabled}
        onForeheadChange={setForeheadEnabled}
        turnChoice={turnChoice}
        onTurnChoiceChange={setTurnChoice}
        onStart={() => {
          const turn = { turnSeconds: turnSecondsFor(deck.gameType, turnChoice) };
          startGame(shuffleEnabled, {
            teams: teamsEnabled && supportsTeams(deck.gameType) ? turn : undefined,
            forehead: foreheadEnabled && supportsForehead(deck.gameType) ? turn : undefined,
          });
        }}
        onResume={resumeGame}
        t={t}
      />
    );
  }

  if (isComplete) {
    return (
      <CompleteScreen
        deck={deck}
        gameModule={gameModule}
        teams={session.teams}
        onRestart={restart}
        t={t}
      />
    );
  }

  const { PlayView, HeaderView } = gameModule;
  const playView = (
    <PlayView
      deck={deck}
      session={session}
      currentCard={currentCard}
      dispatch={dispatch}
    />
  );

  // Module-controlled full-screen state (e.g. Monikers between rounds)
  if (gameModule.showChrome && !gameModule.showChrome(session)) {
    return playView;
  }

  const isTable = gameModule.surface === "table";
  const progress = isTable ? gameModule.progress(session, deck) : null;
  const done = progress ? Math.min(progress.total, progress.completed + 1) : 0;

  return (
    <div
      data-game={deck.gameType}
      className={`flex flex-col ${isTable ? "on-table h-dvh overflow-hidden" : "min-h-dvh"}`}
    >
      {/* Header: on paper it carries the game's colour, so the game stays recognisable. */}
      <header
        className={`pt-safe relative z-10 flex shrink-0 items-center gap-1 px-2 ${
          isTable ? "" : "card-back mb-3 pb-1"
        } ${chromeHidden ? "hidden" : ""}`}
      >
        <Link
          href={`/game/${deck.gameType}`}
          aria-label={t("play.header.exit")}
          title={t("play.header.exit")}
          className="my-1.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full active:bg-foreground/10"
        >
          <X className="size-6" />
        </Link>

        <div className="min-w-0 flex-1 px-1">
          {HeaderView ? (
            <HeaderView deck={deck} session={session} />
          ) : (
            <>
              <p className="font-display truncate py-0.5 text-lg leading-none font-extrabold [font-stretch:80%]">{deck.name}</p>
              {progress && (
                <p className="mt-1 text-sm leading-none font-bold text-muted-foreground tabular-nums">
                  {t("play.progress", { done, total: progress.total })}
                </p>
              )}
            </>
          )}
        </div>

        <LocaleSwitch deckLanguage={deck.language} className="shrink-0 bg-transparent" />
        <button
          type="button"
          onClick={() => setShowRestartDialog(true)}
          aria-label={t("play.header.restart")}
          title={t("play.header.restart")}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full active:bg-foreground/10"
        >
          <RotateCcw className="size-5" />
        </button>
      </header>

      {/* Game body */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col">
        {showResumeCover && gameModule.resumeCover ? (
          <ResumeCover cover={gameModule.resumeCover} onContinue={dismissResumeCover} t={t} />
        ) : (
          <PlayChromeContext.Provider value={setChromeHidden}>
            <TurnPauseContext.Provider value={showRestartDialog}>{playView}</TurnPauseContext.Provider>
          </PlayChromeContext.Provider>
        )}
      </main>

      {/* Restart Confirmation Dialog */}
      <Dialog open={showRestartDialog} onOpenChange={setShowRestartDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-extrabold">{t("play.restart.title")}</DialogTitle>
            <DialogDescription className="text-base">{t("play.restart.body")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2.5">
            <Button variant="secondary" size="lg" onClick={() => setShowRestartDialog(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              size="lg"
              onClick={() => {
                restart();
                setShowRestartDialog(false);
              }}
            >
              {t("play.restart.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Start Screen Component: the deck itself, ready to pick up.
function StartScreen({
  deck,
  hasSavedSession,
  shuffleEnabled,
  onShuffleChange,
  teamsEnabled,
  onTeamsChange,
  foreheadEnabled,
  onForeheadChange,
  turnChoice,
  onTurnChoiceChange,
  onStart,
  onResume,
  t,
}: {
  deck: Deck;
  hasSavedSession: boolean;
  shuffleEnabled: boolean;
  onShuffleChange: (enabled: boolean) => void;
  teamsEnabled: boolean;
  onTeamsChange: (enabled: boolean) => void;
  foreheadEnabled: boolean;
  onForeheadChange: (enabled: boolean) => void;
  turnChoice: TurnLengthChoice;
  onTurnChoiceChange: (choice: TurnLengthChoice) => void;
  onStart: () => void;
  onResume: () => void;
  t: TranslateFn;
}) {
  const game = GAMES[deck.gameType];
  const cardCount = deck.cards.length;
  const showTurnLength =
    (supportsTeams(deck.gameType) && teamsEnabled) || (supportsForehead(deck.gameType) && foreheadEnabled);

  return (
    <div data-game={deck.gameType} className="on-table feathers pt-safe flex min-h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between px-2">
        <Link
          href={`/game/${deck.gameType}`}
          aria-label={t("common.chooseDifferentDeck")}
          className="inline-flex size-11 items-center justify-center rounded-full active:bg-foreground/10"
        >
          <ArrowLeft className="size-6" />
        </Link>
        <LocaleSwitch deckLanguage={deck.language} />
      </header>

      <div className="flex flex-1 flex-col px-4 pb-6">
        {/* The deck, with an edge for every doubling of its card count. */}
        <div
          className="card-back relative flex min-h-[17rem] flex-1 flex-col justify-between overflow-hidden rounded-[1.75rem] p-6 [container-type:inline-size]"
          style={{ boxShadow: deckDepthShadow(cardCount, 2) }}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-lg font-bold">{game.name}</p>
            <GameMark game={deck.gameType} className="size-12 shrink-0" />
          </div>
          <div>
            <h1 className="display-type" style={fitType(deck.name, { maxPx: 76, aspect: 0.7, measure: 80 })}>
              {deck.name}
            </h1>
            <p className="mt-3 text-xl font-bold">{t("common.cardCount", { count: cardCount })}</p>
          </div>
        </div>
      </div>

      <div className="pb-safe-3 grid gap-2.5 px-4">
        <DeckCredits deck={deck} t={t} className="px-1" />

        <label className="flex min-h-14 items-center justify-between px-1 text-lg font-bold">
          {t("play.start.shuffle")}
          <Switch checked={shuffleEnabled} onCheckedChange={onShuffleChange} />
        </label>

        {supportsTeams(deck.gameType) && (
          <label className="flex min-h-14 items-center justify-between px-1 text-lg font-bold">
            {t("teams.switchLabel")}
            <Switch checked={teamsEnabled} onCheckedChange={onTeamsChange} />
          </label>
        )}

        {supportsForehead(deck.gameType) && (
          <div className="px-1">
            <label className="flex min-h-14 items-center justify-between text-lg font-bold">
              {t("forehead.switchLabel")}
              <Switch checked={foreheadEnabled} onCheckedChange={onForeheadChange} />
            </label>
            <p className="-mt-1 text-sm font-bold text-muted-foreground">{t("forehead.switchHint")}</p>
          </div>
        )}

        {showTurnLength && (
          <div className="grid gap-2 px-1">
            <p id="turn-length-label" className="text-lg font-bold">
              {t("teams.turnLength")}
            </p>
            <div role="radiogroup" aria-labelledby="turn-length-label" className="grid grid-cols-[1.9fr_1fr_1fr_1fr] gap-2">
              {TURN_LENGTH_CHOICES.map((choice, index) => {
                const selected = choice === turnChoice;
                return (
                  <button
                    key={choice}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => onTurnChoiceChange(choice)}
                    onKeyDown={(e) => {
                      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
                      if (!step) return;
                      e.preventDefault();
                      const count = TURN_LENGTH_CHOICES.length;
                      const next = (index + step + count) % count;
                      onTurnChoiceChange(TURN_LENGTH_CHOICES[next]);
                      (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
                    }}
                    className={`font-display flex min-h-12 items-center justify-center rounded-xl px-1 text-sm whitespace-nowrap font-extrabold transition-colors ${
                      selected
                        ? "bg-primary text-primary-foreground"
                        : "bg-foreground/12 text-foreground active:bg-foreground/20"
                    }`}
                  >
                    {choice === "auto"
                      ? t("teams.turnAuto", { seconds: turnSecondsFor(deck.gameType, "auto") })
                      : t("teams.turnSeconds", { seconds: choice })}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {hasSavedSession ? (
          <>
            <ActionButton variant="primary" className="w-full" onClick={onResume}>
              {t("play.start.resume")}
            </ActionButton>
            <Button variant="secondary" size="lg" onClick={onStart}>
              {t("play.start.startNew")}
            </Button>
          </>
        ) : (
          <ActionButton variant="primary" className="w-full" onClick={onStart}>
            {t("play.start.start")}
          </ActionButton>
        )}
      </div>
    </div>
  );
}

// Re-entry cover: hides the card's secret until the right people are looking.
function ResumeCover({
  cover,
  onContinue,
  t,
}: {
  cover: NonNullable<AnyGameModule["resumeCover"]>;
  onContinue: () => void;
  t: TranslateFn;
}) {
  return (
    <div data-testid="resume-cover" className="flex flex-1 flex-col justify-between px-5 pt-10">
      <div>
        <h1 className="display-type text-[3rem] [--type-width:84%]">{t(cover.title)}</h1>
        <p className="mt-4 text-xl font-bold">{t(cover.body)}</p>
      </div>
      <div className="pb-safe-3 pt-4">
        <ActionButton variant="primary" className="w-full" onClick={onContinue}>
          {t(cover.action)}
        </ActionButton>
      </div>
    </div>
  );
}

// A tap that lands here right after the last card is the same tap, not a choice.
function blockRepeatedTap(e: React.MouseEvent) {
  if (!allowAction()) e.preventDefault();
}

// Complete Screen Component
function CompleteScreen({
  deck,
  gameModule,
  teams,
  onRestart,
  t,
}: {
  deck: Deck;
  gameModule: AnyGameModule;
  teams?: TeamsState;
  onRestart: () => void;
  t: TranslateFn;
}) {
  const reduceMotion = useReducedMotion();
  const winner = teams ? winningTeam(teams.scores) : null;

  let title = t(gameModule.completeTitle ?? "play.complete.deckTitle");
  if (teams) {
    title = winner === null ? t("teams.tie") : t("teams.wins", { team: t(`teams.name.${winner}`) });
  }

  return (
    <div data-game={deck.gameType} className="on-table feathers pt-safe flex min-h-dvh flex-col overflow-hidden">
      {/* The played cards, fanned out across the table. */}
      <div aria-hidden className={`relative shrink-0 ${teams ? "h-44" : "h-64"}`}>
        {[-2, -1, 0, 1, 2].map((slot) => (
          <motion.div
            key={slot}
            className={`card-back absolute left-1/2 ${teams ? "top-4 -ml-12 h-32 w-24" : "top-14 -ml-16 h-48 w-32"} rounded-2xl border-4 border-paper shadow-[0_10px_24px_-8px_rgb(0_0_0/0.6)]`}
            initial={reduceMotion ? false : { rotate: 0, x: 0, y: 40 }}
            animate={{ rotate: slot * 13, x: slot * (teams ? 34 : 44), y: Math.abs(slot) * (teams ? 8 : 12) }}
            transition={{ type: "spring", stiffness: 180, damping: 15, delay: 0.1 }}
          />
        ))}
      </div>

      <div className={`flex-1 px-6 ${teams ? "pt-4" : "pt-8"}`}>
        <h1 className={`display-type [--type-width:84%] ${teams ? "text-5xl" : "text-[3.75rem]"}`}>
          {title}
        </h1>
        <p className={`text-xl font-bold text-muted-foreground ${teams ? "mt-2" : "mt-4"}`}>{deck.name}</p>
        {teams && (
          <ol data-testid="scoreboard" className="mt-4 grid gap-1">
            {([0, 1] as const).map((team) => (
              <li
                key={team}
                className={`font-display text-3xl font-extrabold ${
                  winner === null || winner === team ? "" : "text-muted-foreground"
                }`}
              >
                {t(`teams.name.${team}`)} — <span className="tabular-nums">{teams.scores[team]}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="pb-safe-3 grid gap-2.5 px-4 pt-4">
        <ActionButton variant="primary" className="w-full" onClick={onRestart}>
          {t("play.complete.playAgain")}
        </ActionButton>
        <Button variant="secondary" size="lg" asChild>
          <Link href={`/game/${deck.gameType}`} onClick={blockRepeatedTap}>{t("common.chooseDifferentDeck")}</Link>
        </Button>
        <Button variant="ghost" asChild>
          <Link href="/" onClick={blockRepeatedTap}>{t("common.backToHome")}</Link>
        </Button>
      </div>
    </div>
  );
}

/** The start-screen choice that reproduces a finished game's turn length. */
function turnChoiceOf(timed: TeamsState | ForeheadState | undefined): TurnLengthChoice {
  const seconds = timed?.turnSeconds;
  return seconds === 30 || seconds === 60 || seconds === 90 ? seconds : "auto";
}
