"use client";

import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n";
import { guarded } from "@/lib/ui/tap-guard";
import type { TeamIndex } from "@/types/session";

interface TurnCoverProps {
  /** The team about to play. Omit when there are no teams (then give `title` and `body`). */
  team?: TeamIndex;
  /** Heading when there is no team. */
  title?: string;
  /** Line under the heading; the default hands the phone to `team`. */
  body?: string;
  /** Small print above the button, e.g. a note about motion access. */
  note?: string;
  /** Small line above the team name, e.g. "Time's up". */
  kicker?: string;
  /** Extra line above the hint, e.g. Monikers' cards remaining. */
  extra?: string;
  onStart: () => void;
  language?: string;
}

/** Hides the card while the phone changes hands; the next team taps to begin. */
export function TurnCover({ team, title, body, note, kicker, extra, onStart, language }: TurnCoverProps) {
  const { t } = useLocale(language);
  const teamName = team === undefined ? (title ?? "") : t(`teams.name.${team}`);
  const line = body ?? (team === undefined ? "" : t("teams.passPhone", { team: teamName }));
  return (
    <div data-testid="turn-cover" className="card-back flex min-h-0 flex-1 flex-col justify-between">
      <div className="px-6 pt-10">
        {kicker && <p className="text-2xl font-bold">{kicker}</p>}
        <h2 className="display-type mt-2 text-[4.5rem] [--type-width:84%]">{teamName}</h2>
        {extra && <p className="mt-6 text-2xl font-bold">{extra}</p>}
        <p className={`${extra ? "mt-1 text-xl" : "mt-6 text-2xl"} font-bold`}>
          {line}
        </p>
      </div>
      <div className="pb-safe-5 px-4">
        {note && <p className="mb-3 text-base font-bold text-muted-foreground">{note}</p>}
        <Button size="lg" className="h-16 w-full bg-ink text-xl text-paper" onClick={guarded(onStart)}>
          {t("teams.startTurn")}
        </Button>
      </div>
    </div>
  );
}
