// The hero island of a subtree's map card: reads the subtree's run state and draws the same controls
// as the board plan card. A subtree with no unfinished work gets the Build button when its card is
// decided, and nothing otherwise. See #ui-build-resume and #ui-build-button.
import { useEffect, useState } from "react";
import type { SubtreeState } from "../../server/board/subtree-run";
import { planDrawerPath } from "../place";
import { BuildControl } from "./build-button";
import { type Send, SubtreeRunControls } from "./subtree-run";

export function SubtreeRunIsland({
  subtree,
  load,
  send,
  tick,
}: {
  subtree: string;
  load: (id: string) => Promise<SubtreeState>;
  send: Send;
  /** Changes each time the board log grew; each change reads again. */
  tick: number;
}) {
  const [state, setState] = useState<SubtreeState | undefined>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new tick reads again
  useEffect(() => {
    let live = true;
    load(subtree).then(
      (read) => live && setState(read),
      () => live && setState(undefined),
    );
    return () => {
      live = false;
    };
  }, [subtree, tick]);
  if (state === undefined) return null;
  return (
    <>
      {state.plan.state === "creating" ? <PlanningMarker plan={state.plan} /> : null}
      <Controls state={state} send={send} />
    </>
  );
}

/** The marker of a plan that works on the subtree: its current step, linked to the plan's drawer. */
function PlanningMarker({ plan }: { plan: SubtreeState["plan"] }) {
  const text = plan.step === undefined ? "Planning" : `Planning · ${plan.step}`;
  return (
    <a
      href={planDrawerPath(plan.subtree)}
      data-part="planning-marker"
      data-plan={plan.plan}
      title={`A plan works on ${plan.subtree}. Open its drawer on the board.`}
      className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-muted"
    >
      <span aria-hidden className="size-1.5 shrink-0 animate-pulse rounded-full bg-current" />
      <span className="min-w-0 truncate">{text}</span>
    </a>
  );
}

function Controls({ state, send }: { state: SubtreeState; send: Send }) {
  if (state.unfinished === 0) {
    return state.build === undefined ? null : (
      <BuildControl
        subtree={state.subtree}
        gate={state.build}
        send={send}
        blocked={state.blocked}
      />
    );
  }
  return <SubtreeRunControls state={state} send={send} where="hero" />;
}
