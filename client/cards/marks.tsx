// The small marks of a card: a dot for a status, a ring for a mark, and the who label.
// See #ui-marks and #ui-counts. Every colour is a named role.
import { cn } from "../lib/utils";

const DOT: Record<string, string> = {
  open: "bg-status-open",
  proto: "bg-status-proto",
  decided: "bg-status-decided",
};

const RING: Record<string, string> = {
  unchallenged: "border-mark-unchallenged",
  stale: "border-mark-stale",
  postponed: "border-mark-postponed",
  paused: "border-mark-postponed",
  fired: "border-mark-stale",
  unmonitored: "border-mark-postponed",
  monitored: "border-border",
};

export function Dot({ status }: { status: string }) {
  return (
    <span
      className={cn("inline-block size-2 shrink-0 rounded-full", DOT[status] ?? "bg-muted")}
      data-status={status}
      aria-hidden="true"
    />
  );
}

export function Ring({ mark }: { mark: string }) {
  return (
    <span
      className={cn(
        "inline-block size-2 shrink-0 rounded-full border-[1.5px]",
        RING[mark] ?? "border-muted",
      )}
      data-mark={mark}
      aria-hidden="true"
    />
  );
}

/** The who label, with the unchallenged ring beside it. Nothing when nobody decides yet. */
export function WhoLabel({ who, unchallenged }: { who: string; unchallenged: boolean }) {
  if (who === "" && !unchallenged) return null;
  return (
    <span data-part="who" className="inline-flex items-center gap-1 text-muted">
      {who}
      {unchallenged ? <Ring mark="unchallenged" /> : null}
    </span>
  );
}
