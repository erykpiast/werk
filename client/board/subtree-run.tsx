// The Resume and Restart controls of a subtree, drawn on its map card and on its board plan card from the
// same state. See #ui-build-resume. Both are writes with the server's token; while a run is in
// progress on the subtree or an ancestor they stay visible, disabled, and name the blocking run.
import { useEffect, useState } from "react";
import type { SubtreeState } from "../../server/board/subtree-run";
import type { WriteResult } from "../card-actions";
import { BOARD, pathOf, planPath } from "../place";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

/** The one line that names the run blocking a start; its link opens that run's plan card on the board. */
export function BlockedBy({ blocked }: { blocked: NonNullable<SubtreeState["blocked"]> }) {
  return (
    <span data-part="blocked-by" className="min-w-0 break-words text-mark-stale">
      Blocked by the run on{" "}
      <a
        href={planPath(blocked.subtree)}
        data-blocker={blocked.subtree}
        title={blocked.run}
        className="underline"
      >
        {blocked.subtree}
      </a>
    </span>
  );
}

export type Send = (path: string) => Promise<WriteResult>;

export const resumePath = (subtree: string) => `/api/subtree-resume/${encodeURIComponent(subtree)}`;
export const restartPath = (subtree: string) =>
  `/api/subtree-restart/${encodeURIComponent(subtree)}`;

/** How long the controls wait for the state to show the run after the server took a start. */
const ASKED_MS = 15000;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One plain sentence on how the run of the subtree stands. */
export function runLine(state: SubtreeState): string {
  switch (state.run.state) {
    case "running":
      return "A run is in progress.";
    case "stopped":
      return `The run stopped: ${state.run.reason ?? "no reason was recorded"}.`;
    case "ended":
      return "The run ended.";
    default:
      return "No run has started.";
  }
}

export function SubtreeRunControls({
  state,
  send,
  where,
  compact,
  onOpenDigest,
}: {
  state: SubtreeState;
  send: Send;
  /** Where the controls sit: the card hero or the board plan card. */
  where: "hero" | "board";
  /** Leaves out the run sentence, where the plan card already says how the plan stands. */
  compact?: boolean;
  onOpenDigest?: (run: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  // True from a write the server took until the state shows the run: no second press in between.
  const [asked, setAsked] = useState(false);
  const stamp = `${state.run.state}:${state.run.id ?? ""}:${state.blocked?.run ?? ""}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new run state ends the wait
  useEffect(() => setAsked(false), [stamp]);
  // A start that the server took but that records no run must not leave the controls disabled.
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => {
      setAsked(false);
      setError("The run did not start. Try again.");
    }, ASKED_MS);
    return () => clearTimeout(timer);
  }, [asked]);

  const disabled = busy || asked || state.blocked !== undefined || state.run.state === "running";
  const blocker = state.blocked;

  async function start(path: string) {
    setBusy(true);
    setError(undefined);
    try {
      const result = await send(path);
      if (result.ok) {
        setConfirming(false);
        setAsked(true);
      } else setError(result.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      data-part="subtree-run"
      data-where={where}
      data-subtree={state.subtree}
      data-run={state.run.state}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm"
    >
      {compact ? null : (
        <span data-part="run-state" className="min-w-0 break-words text-muted">
          {runLine(state)}
        </span>
      )}
      {state.digest !== undefined && state.run.state !== "running" && onOpenDigest !== undefined ? (
        <button
          type="button"
          data-part="digest-link"
          className="text-link underline outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onOpenDigest(state.digest?.run ?? "")}
        >
          Digest
        </button>
      ) : null}
      {where === "hero" ? (
        <a data-part="board-link" href={pathOf(BOARD)} className="text-link underline">
          Board
        </a>
      ) : null}
      <Button
        type="button"
        size="sm"
        data-action="resume"
        className="px-3 font-semibold"
        disabled={disabled}
        onClick={() => start(resumePath(state.subtree))}
      >
        Resume
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="px-1.5 text-xs"
        data-action="restart"
        disabled={disabled}
        onClick={() => setConfirming(true)}
      >
        Restart…
      </Button>
      {blocker === undefined ? null : <BlockedBy blocked={blocker} />}
      <Dialog open={confirming && !disabled} onOpenChange={setConfirming} modal={false}>
        <DialogContent inline data-part="restart-confirm" className="basis-full text-sm">
          <DialogHeader>
            <DialogTitle>Restart {state.subtree}?</DialogTitle>
            <DialogDescription>
              It cancels every running build and keeps its branch, archives every unfinished ticket,
              keeps the done ones, then places the tickets again and runs.
            </DialogDescription>
          </DialogHeader>
          <ul data-part="restart-list" className="m-0 grid list-none gap-0.5 p-0">
            {state.restart.builds.map((b) => (
              <li key={b.id} data-end="build" className="min-w-0 break-words">
                Cancel build {b.id} of {b.ticket}
              </li>
            ))}
            {state.restart.tickets.map((t) => (
              <li key={t.id} data-end="ticket" className="min-w-0 break-words">
                Archive {t.id} ({t.column}): {t.title}
              </li>
            ))}
            <li data-end="done" className="text-muted">
              {count(state.restart.done, "done ticket stays", "done tickets stay")}
            </li>
          </ul>
          <DialogFooter className="flex-col items-stretch">
            <Button
              type="button"
              size="sm"
              data-answer="confirm"
              disabled={disabled}
              onClick={() => start(restartPath(state.subtree))}
            >
              Restart
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-answer="cancel"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {error === undefined ? null : (
        <span data-part="error" role="alert" className="text-mark-removal">
          {error}
        </span>
      )}
    </div>
  );
}
