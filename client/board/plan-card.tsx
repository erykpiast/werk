// The plan card of a subtree: a lasting card above the board columns, coloured by its state. It names the
// subtree as a link to its map card, pulses with the current step while creating, shows the ticket count
// otherwise, and carries the run controls. At most four lines high. See #ui-board-plan.
import { useEffect, useRef } from "react";
import type { PlanCardState } from "../../server/board/plan-card";
import type { SubtreeState } from "../../server/board/subtree-run";
import { pathOf } from "../place";
import { type Send, SubtreeRunControls } from "./subtree-run";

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
}: {
  state: SubtreeState;
  /** True while a ticket's plan link points at this card. */
  selected?: boolean;
  send?: Send;
  onOpenDigest?: (run: string) => void;
}) {
  const { plan } = state;
  const look = LOOK[plan.state];
  const detail = planDetail(plan);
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
      </span>
      <span
        data-part="plan-detail"
        title={detail}
        className={`block min-w-0 truncate text-xs ${plan.state === "stopped" ? "text-mark-stale" : "text-muted"}`}
      >
        {detail}
      </span>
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
