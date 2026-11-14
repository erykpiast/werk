// The event that records one builder pass of a build: its number and the loop's own verdict.
// See #build-stateless and #build-ticket.
import { FAILURE_CLASSES } from "../../pipeline/failure-class";
import { gateError } from "../../pipeline/gate";
import {
  type BoardEventType,
  type BoardGrade,
  type BoardPass,
  registerBoardEventType,
} from "../fold";

export const RESULTS = ["green", "red", "stopped"] as const;

/** What stopped a pass that no verdict ended. See #build-archive-ends. */
export const STOPPED_BY = ["archive"] as const;

/** The cause a red pass names when its verdict comes from the judge. See #build-failure-record. */
export const CAUSES = ["judge", "judge-defect", "review", "held-out"] as const;

/** A review is the list of findings that the reviewer of the pass reported. See #pipe-review. */
function isReview(value: unknown): boolean {
  const findings = (value as { findings?: unknown } | null)?.findings;
  if (!Array.isArray(findings)) return false;
  return findings.every((finding) => {
    const f = finding as Record<string, unknown> | null;
    return (
      typeof f?.area === "string" &&
      typeof f.severity === "string" &&
      typeof f.file === "string" &&
      typeof f.impact === "string" &&
      typeof f.fix === "string" &&
      (f.line === undefined || Number.isInteger(f.line))
    );
  });
}

function isFingerprint(value: unknown): boolean {
  const f = value as { tree?: unknown; red?: unknown } | null;
  return (
    typeof f?.tree === "string" &&
    f.tree !== "" &&
    Array.isArray(f.red) &&
    f.red.every((id) => typeof id === "string")
  );
}

function isGrade(value: unknown): boolean {
  const grade = value as { lines?: unknown; missing?: unknown; advice?: unknown } | null;
  if (!grade || !Array.isArray(grade.lines)) return false;
  const text = (list: unknown) => Array.isArray(list) && list.every((i) => typeof i === "string");
  if (!text(grade.missing) || !text(grade.advice)) return false;
  return grade.lines.every((line) => {
    const l = line as Record<string, unknown> | null;
    return (
      typeof l?.id === "string" &&
      typeof l.label === "string" &&
      typeof l.gap === "string" &&
      typeof l.pass === "boolean" &&
      Number.isInteger(l.score)
    );
  });
}

export const passRecorded: BoardEventType = {
  type: "pass_recorded",
  check(board, event) {
    const { build, pass, result } = event;
    if (typeof build !== "string" || build === "") return "a pass names its build";
    const found = board.builds?.[build];
    if (!found) return `build ${build} has no start`;
    if (found.ended !== undefined) return `build ${build} already ended`;
    if (pass !== found.passes + 1) return `the next pass of build ${build} is ${found.passes + 1}`;
    if (typeof result !== "string" || !(RESULTS as readonly string[]).includes(result)) {
      return `a pass is ${RESULTS.join(", ")}`;
    }
    // A stopped pass is no failure: it names its cause, so it counts no retry.
    if (result === "stopped" && event.stoppedBy !== "archive") {
      return `a stopped pass names what stopped it: ${STOPPED_BY.join(", ")}`;
    }
    if (result !== "stopped" && event.stoppedBy !== undefined) {
      return "only a stopped pass names what stopped it";
    }
    if (event.cause !== undefined) {
      if (!(CAUSES as readonly string[]).includes(event.cause as string)) {
        return `a pass cause is ${CAUSES.join(", ")}`;
      }
      if (result !== "red") return "only a red pass has a cause";
    }
    // A gate, when present, is a known one. A red pass already in the log may have none.
    if (event.gate !== undefined) {
      if (result !== "red") return "only a red pass names a gate";
      const bad = gateError(event.gate);
      if (bad !== undefined) return bad;
    }
    if (event.class !== undefined) {
      if (!(FAILURE_CLASSES as readonly string[]).includes(event.class as string)) {
        return `a failure class is ${FAILURE_CLASSES.join(", ")}`;
      }
      if (result !== "red") return "only a red pass has a failure class";
    }
    if (event.fingerprint !== undefined && !isFingerprint(event.fingerprint)) {
      return "a fingerprint holds a tree and the ids of what was red";
    }
    if (
      event.masked !== undefined &&
      !(Array.isArray(event.masked) && event.masked.every((t) => typeof t === "string"))
    ) {
      return "masked tests are a list of test names";
    }
    if (event.hint !== undefined && typeof event.hint !== "string") return "a hint is text";
    if (event.grade !== undefined && !isGrade(event.grade)) {
      return "a grade holds its lines, its missing ids and its advice";
    }
    if (event.review !== undefined && !isReview(event.review)) {
      return "a review holds its findings, each with an area, a severity, a file, an impact and a fix";
    }
    return undefined;
  },
  // A new red pass names the gate that failed it; its cause is the failure class. See #ms-fail.
  checkWrite(_board, event) {
    return event.result === "red" ? gateError(event.gate) : undefined;
  },
  apply(board, event) {
    const found = board.builds?.[event.build as string];
    if (!found) return;
    found.passes = event.pass as number;
    if (event.grade !== undefined) found.grade = event.grade as BoardGrade;
    board.passLog ??= [];
    board.passLog.push({
      ticket: found.ticket,
      build: event.build as string,
      pass: event.pass as number,
      result: event.result as string,
      ...(event.gate ? { gate: event.gate as BoardPass["gate"] } : {}),
      ...(typeof event.stoppedBy === "string" ? { stoppedBy: event.stoppedBy } : {}),
      ...(typeof event.class === "string" ? { class: event.class } : {}),
      ...(event.fingerprint ? { fingerprint: event.fingerprint as BoardPass["fingerprint"] } : {}),
      ...(Array.isArray(event.masked) && event.masked.length > 0
        ? { masked: event.masked as string[] }
        : {}),
      ...(typeof event.hint === "string" ? { hint: event.hint } : {}),
      ...(event.grade ? { grade: event.grade as BoardGrade } : {}),
      ...(event.review ? { review: event.review as NonNullable<BoardPass["review"]> } : {}),
      ...(typeof event.at === "string" ? { at: event.at } : {}),
    });
  },
};

registerBoardEventType(passRecorded);
