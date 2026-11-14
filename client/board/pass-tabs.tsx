// One flat row of tabs, a tab for every pass of every build of a ticket, oldest first. A tab's label is
// two numbers, its colour is its pass's state, and a gap sets the builds apart. See #ui-board-pipeline.
import { useState } from "react";
import { defaultTab, type PassState, type PassTab } from "../../server/board/pass-tabs";
import { Button } from "../ui/button";
import { type LoadStep, PassBoxes } from "./pass-boxes";

const STATE_CLASS: Record<PassState, string> = {
  running: "border-line-building bg-line-building-bg text-line-building",
  failed: "border-line-failed bg-line-failed-bg text-line-failed",
  passed: "border-line-done bg-line-done-bg text-line-done",
  pending: "border-border bg-surface-sunken text-muted",
};

/** The state in words, for the hover text and the screen reader; the label itself holds none. */
const STATE_WORD: Record<PassState, string> = {
  running: "running",
  failed: "failed",
  passed: "passed",
  pending: "not started",
};

export function PassTabs({ passes, loadStep }: { passes: PassTab[]; loadStep?: LoadStep }) {
  // The person's pick, by label, so a refresh that redraws the tabs keeps it. A label that is gone falls back.
  const [chosen, setChosen] = useState<string | undefined>();
  if (passes.length === 0) {
    return (
      <p
        data-part="passes-empty"
        className="m-0 rounded-md border border-dashed border-border px-3 py-4 text-center text-muted"
      >
        No build has started for this ticket.
      </p>
    );
  }
  const selected = passes.some((p) => p.label === chosen) ? chosen : defaultTab(passes);
  const current = passes.find((p) => p.label === selected);
  return (
    <div className="grid min-w-0 gap-2">
      <div
        data-part="pass-tabs"
        role="tablist"
        className="flex min-w-0 flex-wrap items-center gap-1"
      >
        {passes.map((tab, index) => {
          const newBuild = index > 0 && passes[index - 1]?.build !== tab.build;
          return (
            <Button
              key={tab.label}
              role="tab"
              type="button"
              variant="ghost"
              size="sm"
              data-part="pass-tab"
              data-pass={tab.label}
              data-state={tab.state}
              aria-selected={tab.label === selected}
              aria-label={`${tab.label}, ${STATE_WORD[tab.state]}`}
              title={STATE_WORD[tab.state]}
              onClick={() => setChosen(tab.label)}
              className={`border tabular-nums ${STATE_CLASS[tab.state]} ${
                newBuild ? "ml-3" : ""
              } ${tab.label === selected ? "ring-2 ring-ring" : ""}`}
            >
              {tab.label}
            </Button>
          );
        })}
      </div>
      {current ? <PassBoxes tab={current} passes={passes} loadStep={loadStep} /> : null}
    </div>
  );
}
