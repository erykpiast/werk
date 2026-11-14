// The hero island of a subtree's map card: reads the subtree's run state and draws the same controls
// as the board plan card. It draws nothing for a subtree with no unfinished work. See #ui-build-resume.
import { useEffect, useState } from "react";
import type { SubtreeState } from "../../server/board/subtree-run";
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
  if (state === undefined || state.unfinished === 0) return null;
  return <SubtreeRunControls state={state} send={send} where="hero" />;
}
