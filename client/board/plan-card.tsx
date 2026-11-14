// The plan card of a subtree: a lasting card above the board columns, coloured by its state. It names the
// subtree as a link to its map card, pulses with the current step while creating, shows the ticket count
// otherwise, and carries the run controls. At most four lines high. See #ui-board-plan.
import { useEffect, useRef, useState } from "react";
import type { PlanCardState } from "../../server/board/plan-card";
import type { SubtreeState } from "../../server/board/subtree-run";
import { pathOf } from "../place";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { type Send, SubtreeRunControls } from "./subtree-run";

export const stopPath = (subtree: string) => `/api/subtree-stop/${encodeURIComponent(subtree)}`;

/** The states whose process still works, so the stop control is shown. */
const STOPPABLE: PlanCardState[] = ["creating", "building", "final check"];

/** The stop control of a plan card: a press asks for a confirmation, then ends the plan and run process. */
function StopControl({ subtree, send }: { subtree: string; send: Send }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  async function stop() {
    setBusy(true);
    setError(undefined);
    try {
      const result = await send(stopPath(subtree));
      if (result.ok) setConfirming(false);
      else setError(result.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        data-action="stop"
        className="h-auto shrink-0 px-1.5 py-0 text-xs"
        onClick={() => setConfirming(true)}
      >
        Stop…
      </Button>
      <Dialog open={confirming} onOpenChange={setConfirming} modal={false}>
        <DialogContent inline data-part="stop-confirm" className="basis-full text-sm">
          <DialogHeader>
            <DialogTitle>Stop {subtree}?</DialogTitle>
            <DialogDescription>
              It ends the whole plan and run process of this subtree. The tickets stay on the board.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col items-stretch">
            <Button type="button" size="sm" data-answer="stop" disabled={busy} onClick={stop}>
              Stop
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-answer="keep"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Keep running
            </Button>
          </DialogFooter>
          {error === undefined ? null : (
            <span data-part="error" role="alert" className="text-mark-removal">
              {error}
            </span>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One border and one text colour role for each state. */
const LOOK: Record<PlanCardState, { border: string; text: string }> = {
  creating: { border: "border-l-mark-proposed", text: "text-mark-proposed" },
  building: { border: "border-l-status-open", text: "text-status-open" },
  "final check": { border: "border-l-status-proto", text: "text-status-proto" },
  done: { border: "border-l-status-decided", text: "text-status-decided" },
  stopped: { border: "border-l-mark-stale", text: "text-mark-stale" },
};

const count = (n: number) => `${n} ${n === 1 ? "ticket" : "tickets"}`;

/** The second line of the card: the running step, the stop reason, or the ticket count. */
export function planDetail(plan: SubtreeState["plan"]): string {
  if (plan.state === "creating") return plan.step ?? "starting";
  if (plan.state === "stopped") return plan.reason ?? "no reason was recorded";
  return count(plan.tickets);
}

export function PlanCard({
  state,
  send,
  onOpenDigest,
  selected,
  open,
  onOpen,
}: {
  state: SubtreeState;
  /** True while this plan's drawer is open. */
  open?: boolean;
  /** Opens the plan's drawer. Without it the detail line is plain text. */
  onOpen?: () => void;
  /** True while a ticket's plan link points at this card. */
  selected?: boolean;
  send?: Send;
  onOpenDigest?: (run: string) => void;
}) {
  const { plan } = state;
  const look = LOOK[plan.state];
  const detail = planDetail(plan);
  const detailClass = `block min-w-0 truncate text-xs ${plan.state === "stopped" ? "text-mark-stale" : "text-muted"}`;
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [selected]);
  return (
    <li
      ref={ref}
      data-selected={selected ? "true" : "false"}
      data-plan-card={state.subtree}
      data-plan-state={plan.state}
      className={`grid min-w-[240px] flex-1 basis-0 content-start gap-1 rounded-md border border-l-4 bg-surface px-2 py-1 text-sm ${look.border} ${selected ? "border-ring ring-1 ring-ring" : "border-border"}`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <a
          data-part="plan-name"
          href={pathOf({ kind: "card", id: state.subtree })}
          title={state.subtree}
          className="min-w-0 flex-1 truncate font-medium text-link underline"
        >
          {state.subtree}
        </a>
        <span
          data-part="plan-state"
          className={`flex shrink-0 items-center gap-1 text-xs font-medium ${look.text}`}
        >
          {plan.state === "creating" ? (
            <span
              data-part="pulse"
              role="img"
              aria-label="Planning now"
              className="size-2 animate-pulse rounded-full bg-pulse motion-reduce:animate-none"
            />
          ) : null}
          {plan.state}
        </span>
        {send && STOPPABLE.includes(plan.state) ? (
          <StopControl subtree={state.subtree} send={send} />
        ) : null}
      </span>
      {onOpen === undefined ? (
        <span data-part="plan-detail" title={detail} className={detailClass}>
          {detail}
        </span>
      ) : (
        <button
          type="button"
          data-part="plan-open"
          aria-expanded={open ? "true" : "false"}
          title={detail}
          onClick={onOpen}
          className={`${detailClass} cursor-pointer rounded text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring`}
        >
          <span data-part="plan-detail">{detail}</span>
        </button>
      )}
      {state.unfinished > 0 && send ? (
        <SubtreeRunControls
          state={state}
          send={send}
          where="board"
          compact
          onOpenDigest={onOpenDigest}
        />
      ) : null}
    </li>
  );
}
