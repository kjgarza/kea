interface TurnTimerBarProps {
  secondsLeft: number;
  totalSeconds: number;
  /** The clock is running (not idle or over). */
  active: boolean;
  /** Team up, shown before the bar. */
  label?: string;
}

/** Remaining-time bar plus "NNs" readout. Lives outside the card so it stays put while cards change. */
export function TurnTimerBar({ secondsLeft, totalSeconds, active, label }: TurnTimerBarProps) {
  const isLow = active && secondsLeft <= 10;
  return (
    <div className="flex shrink-0 items-center gap-3 px-4 pt-2">
      {label && (
        <span data-testid="team-chip" className="font-display shrink-0 text-base leading-none font-extrabold whitespace-nowrap">
          {label}
        </span>
      )}
      <div className="h-3 flex-1 overflow-hidden rounded-full bg-foreground/15">
        <div
          className={`h-full origin-left rounded-full transition-transform duration-1000 ease-linear ${
            isLow ? "bg-game" : "bg-foreground"
          }`}
          style={{ transform: `scaleX(${secondsLeft / totalSeconds})` }}
        />
      </div>
      <span
        className={`font-display w-14 text-right text-2xl leading-none font-extrabold tabular-nums ${
          active ? "" : "text-muted-foreground"
        }`}
      >
        {String(secondsLeft).padStart(2, "0")}s
      </span>
    </div>
  );
}
