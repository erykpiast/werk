// The hero island of a subtree's map card: reads the subtree's run state and draws the same controls
// as the board plan card. A subtree with no unfinished work gets the Build button when its card is
// decided, and nothing otherwise. See #ui-build-resume and #ui-build-button.
import { useEffect, useState } from "react";
import type { SubtreeState } from "../../server/board/subtree-run";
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
