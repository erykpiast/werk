// The selected pass as boxes in columns joined by lines, and the details of the clicked box below them.
// A box shows its step's name, state and wall time; a dashed box is a step the pass never reached.
// See #ui-board-pipeline and #how-ui-states.
import { Fragment, useEffect, useState } from "react";
import { type Box, type BoxState, layoutBoxes, wallText } from "../../server/board/pass-boxes";
import type { PassTab } from "../../server/board/pass-tabs";
import type { StepDetail } from "../../server/board/step-detail";
import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";

export type LoadStep = (run: string, stepId: string) => Promise<StepDetail>;

const STATE_CLASS: Record<BoxState, string> = {
  running: "border-line-building bg-line-building-bg text-line-building",
  failed: "border-line-failed bg-line-failed-bg text-line-failed",
  passed: "border-line-done bg-line-done-bg text-line-done",
  pending: "border-border bg-surface-sunken text-muted",
};

const STATE_WORD: Record<BoxState, string> = {
  running: "running",
  failed: "failed",
  passed: "passed",
  pending: "not started",
};

/** The steps of the same build's earlier passes, newest first. */
export function earlierSteps(passes: PassTab[], tab: PassTab) {
  return passes
    .filter((p) => p.run === tab.run && p.pass < tab.pass)
    .sort((a, b) => b.pass - a.pass)
    .map((p) => p.steps);
}

export function PassBoxes({
  tab,
  passes,
  loadStep,
}: {
  tab: PassTab;
  passes: PassTab[];
  loadStep?: LoadStep;
}) {
  const columns = layoutBoxes(tab.steps, earlierSteps(passes, tab));
  const [picked, setPicked] = useState<string | undefined>();
  // A pass that is gone, or another pass, closes the details.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the pick belongs to one pass
  useEffect(() => setPicked(undefined), [tab.label]);
  if (columns.length === 0) {
    return (
      <p
        data-part="boxes-empty"
        className="m-0 rounded-md border border-dashed border-border px-3 py-4 text-center text-muted"
      >
        {tab.state === "running" ? "The pass has recorded no step yet." : "No step was recorded."}
      </p>
    );
  }
  return (
    <div data-part="pass-steps" className="grid min-w-0 gap-2">
      <div
        data-part="boxes"
        role="toolbar"
        aria-label={`Steps of pass ${tab.label}`}
        className="flex min-w-0 items-center overflow-x-auto pb-1"
      >
        {columns.map((column, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a column has no id of its own
          <Fragment key={index}>
            {index === 0 ? null : (
              <span data-part="box-link" aria-hidden className="h-px w-4 shrink-0 bg-border" />
            )}
            <ul
              data-part="box-column"
              className="m-0 grid w-36 shrink-0 list-none content-center gap-1 p-0"
            >
              {column.map((box) => (
                <li key={box.stepId ?? `dashed-${box.name}`} className="min-w-0">
                  <BoxButton
                    box={box}
                    open={box.stepId !== undefined && box.stepId === picked}
                    onPick={() => setPicked(box.stepId === picked ? undefined : box.stepId)}
                  />
                </li>
              ))}
            </ul>
          </Fragment>
        ))}
      </div>
      {picked === undefined ? null : (
        <StepDetails key={picked} run={tab.run} stepId={picked} loadStep={loadStep} />
      )}
    </div>
  );
}

function BoxButton({ box, open, onPick }: { box: Box; open: boolean; onPick: () => void }) {
  const state = STATE_WORD[box.state];
  const wall = wallText(box.wallMs);
  return (
    <Button
      type="button"
      variant="ghost"
      data-part="box"
      data-state={box.state}
      data-dashed={box.dashed ? "true" : "false"}
      data-step={box.name}
      disabled={box.stepId === undefined}
      aria-pressed={box.stepId === undefined ? undefined : open}
      aria-label={`${box.name}, ${state}${wall === "" ? "" : `, ${wall}`}`}
      onClick={onPick}
      className={`h-auto w-full min-w-0 flex-col items-stretch gap-0 border px-2 py-1 text-left ${
        STATE_CLASS[box.state]
      } ${box.dashed ? "border-dashed disabled:opacity-70" : ""} ${open ? "ring-2 ring-ring" : ""}`}
    >
      <span data-part="box-name" className="min-w-0 truncate text-xs font-medium" title={box.name}>
        {box.name}
      </span>
      <span className="flex min-w-0 justify-between gap-1 text-xs">
        <span data-part="box-state" className="min-w-0 truncate" title={state}>
          {state}
        </span>
        <span data-part="box-wall" className="shrink-0 tabular-nums">
          {wall}
        </span>
      </span>
    </Button>
  );
}

type Read = { state: "loading" } | { state: "failed" } | { state: "ok"; detail: StepDetail };

function StepDetails({
  run,
  stepId,
  loadStep,
}: {
  run: string;
  stepId: string;
  loadStep?: LoadStep;
}) {
  const [read, setRead] = useState<Read>({ state: "loading" });
  const [again, setAgain] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new pick or a retry reads again
  useEffect(() => {
    let current = true;
    setRead({ state: "loading" });
    if (!loadStep) {
      setRead({ state: "failed" });
      return;
    }
    loadStep(run, stepId).then(
      (detail) => current && setRead({ state: "ok", detail }),
      () => current && setRead({ state: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [run, stepId, again]);
  if (read.state === "loading") {
    return (
      <div
        data-part="step-loading"
        role="status"
        aria-busy="true"
        aria-label="Loading the step"
        className="grid gap-2"
      >
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (read.state === "failed") {
    return (
      <Alert data-part="step-failed">
        <p>The step could not be read.</p>
        <div>
          <Button size="sm" onClick={() => setAgain((n) => n + 1)}>
            Read again
          </Button>
        </div>
      </Alert>
    );
  }
  const { detail } = read;
  return (
    <section
      data-part="step-details"
      aria-label={`Details of ${detail.step}`}
      className="grid min-w-0 gap-2 rounded-md border border-border p-2"
    >
      <h3 className="m-0 min-w-0 truncate text-xs font-medium" title={detail.step}>
        {detail.step}
      </h3>
      {detail.gate === undefined && detail.cause === undefined ? null : (
        <p data-part="step-why" className="m-0 min-w-0 break-words text-xs text-line-failed">
          {detail.gate === undefined ? null : (
            <>
              Gate: <span data-part="step-gate">{detail.gate}</span>
            </>
          )}
          {detail.gate !== undefined && detail.cause !== undefined ? ". " : null}
          {detail.cause === undefined ? null : (
            <>
              Cause: <span data-part="step-cause">{detail.cause}</span>
            </>
          )}
        </p>
      )}
      {detail.failedTests === undefined ? null : (
        <ul
          data-part="failed-tests"
          aria-label="Failed tests"
          className="m-0 grid list-none gap-0.5 p-0"
        >
          {detail.failedTests.map((name) => (
            <li key={name} data-part="failed-test" className="min-w-0 break-words text-xs">
              <code>{name}</code>
            </li>
          ))}
        </ul>
      )}
      {detail.grade === undefined ? null : <Grade grade={detail.grade} />}
      {detail.review === undefined ? null : <Review review={detail.review} />}
      {detail.output === undefined ? null : (
        <pre
          data-part="step-output"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling output must take focus for the keyboard
          tabIndex={0}
          title="Check output"
          className="m-0 max-h-60 overflow-auto rounded-md bg-surface-sunken p-2 font-mono text-xs"
        >
          {detail.output}
        </pre>
      )}
    </section>
  );
}

function Grade({ grade }: { grade: NonNullable<StepDetail["grade"]> }) {
  return (
    <ul data-part="grade-lines" aria-label="Grade lines" className="m-0 grid list-none gap-1 p-0">
      {grade.lines.map((line) => (
        <li
          key={line.id}
          data-part="grade-line"
          data-pass={line.pass ? "true" : "false"}
          className="grid min-w-0 gap-0.5 text-xs"
        >
          <span className="flex min-w-0 gap-2">
            <span data-part="grade-score" className="shrink-0 tabular-nums font-medium">
              {line.score}/5
            </span>
            <span className="min-w-0 break-words">{line.label}</span>
          </span>
          {line.gap === "" ? null : (
            <span data-part="grade-comment" className="min-w-0 break-words text-muted">
              {line.gap}
            </span>
          )}
        </li>
      ))}
      {grade.missing.map((id) => (
        <li key={id} data-part="grade-missing" className="min-w-0 break-words text-xs text-muted">
          {id}: no verdict
        </li>
      ))}
    </ul>
  );
}

function Review({ review }: { review: NonNullable<StepDetail["review"]> }) {
  if (review.findings.length === 0) {
    return (
      <p data-part="review-none" className="m-0 text-xs text-muted">
        The review found nothing.
      </p>
    );
  }
  return (
    <ul data-part="findings" aria-label="Review findings" className="m-0 grid list-none gap-1 p-0">
      {review.findings.map((f) => (
        <li
          key={`${f.area}|${f.file}|${f.line ?? ""}|${f.impact}`}
          data-part="finding"
          className="grid min-w-0 gap-0.5 text-xs"
        >
          <span className="flex min-w-0 flex-wrap gap-x-2">
            <span data-part="finding-severity" className="shrink-0 font-medium">
              {f.severity}
            </span>
            <span className="min-w-0 break-words text-muted">
              {f.area} · {f.file}
              {f.line === undefined ? "" : `:${f.line}`}
            </span>
          </span>
          <span className="min-w-0 break-words">{f.impact}</span>
          <span className="min-w-0 break-words text-muted">Fix: {f.fix}</span>
        </li>
      ))}
    </ul>
  );
}
