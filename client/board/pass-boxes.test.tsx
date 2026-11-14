import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PassStep, PassTab } from "../../server/board/pass-tabs";
import type { StepDetail } from "../../server/board/step-detail";
import { PassBoxes } from "./pass-boxes";

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const at = (s: number) => new Date(Date.UTC(2026, 10, 9, 10, 0, s)).toISOString();
const step = (name: string, from: number, to: number, result = "green"): PassStep => ({
  stepId: name,
  step: name,
  startedAt: at(from),
  endedAt: at(to),
  wallMs: (to - from) * 1000,
  result,
});
const tab = (pass: number, steps: PassStep[], state: PassTab["state"] = "failed"): PassTab => ({
  run: "b1",
  build: 1,
  pass,
  label: `1 - ${pass}`,
  state,
  steps,
});

const boxes = () => [...host.querySelectorAll('[data-part="box"]')] as HTMLElement[];
const part = (name: string) => host.querySelector(`[data-part="${name}"]`) as HTMLElement | null;

async function draw(
  passes: PassTab[],
  selected: PassTab,
  load?: (run: string, id: string) => Promise<StepDetail>,
) {
  await act(async () =>
    root.render(<PassBoxes tab={selected} passes={passes} {...(load ? { loadStep: load } : {})} />),
  );
}

test("each box shows its name, state and wall time; parallel checks share a column", async () => {
  const pass = tab(1, [
    step("builder", 0, 10, "ok"),
    step("check lint", 11, 20),
    step("check test", 12, 25, "red"),
    step("grader", 26, 40, "ok"),
  ]);
  await draw([pass], pass);
  expect(boxes().map((b) => b.getAttribute("data-step"))).toEqual([
    "builder",
    "check lint",
    "check test",
    "grader",
  ]);
  const columns = [...host.querySelectorAll('[data-part="box-column"]')];
  expect(columns.map((c) => c.querySelectorAll('[data-part="box"]').length)).toEqual([1, 2, 1]);
  expect(host.querySelectorAll('[data-part="box-link"]').length).toBe(2);
  const test = boxes()[2] as HTMLElement;
  expect(test.querySelector('[data-part="box-name"]')?.textContent).toBe("check test");
  expect(test.querySelector('[data-part="box-state"]')?.textContent).toBe("failed");
  expect(test.querySelector('[data-part="box-wall"]')?.textContent).toBe("13 s");
  expect(test.className).toContain("line-failed");
});

test("a step the pass never reached is dashed and cannot be opened", async () => {
  const stopped = tab(2, [step("builder", 0, 10, "ok"), step("check lint", 11, 20, "red")]);
  const earlier = tab(1, [
    step("builder", 0, 10, "ok"),
    step("check lint", 11, 20),
    step("check test", 21, 30),
  ]);
  await draw([earlier, stopped], stopped);
  const dashed = boxes().filter((b) => b.getAttribute("data-dashed") === "true");
  expect(dashed.map((b) => b.getAttribute("data-step"))).toEqual(["check test"]);
  expect(dashed[0]?.className).toContain("border-dashed");
  expect((dashed[0] as HTMLButtonElement).disabled).toBe(true);
  expect(dashed[0]?.getAttribute("data-state")).toBe("pending");
});

test("a pass with no step shows an empty look, and a running one says so", async () => {
  await draw([], tab(1, [], "failed"));
  expect(part("boxes-empty")?.textContent).toBe("No step was recorded.");
  await draw([], tab(1, [], "running"));
  expect(part("boxes-empty")?.textContent).toContain("no step yet");
});

test("a click on a red check box shows its failed tests, its gate and its cause", async () => {
  const pass = tab(1, [step("check test", 0, 5, "red")]);
  const asked: string[][] = [];
  await draw([pass], pass, async (run, id) => {
    asked.push([run, id]);
    return {
      step: "check test",
      state: "failed",
      gate: "test",
      cause: "code",
      failedTests: ["one broken test"],
      output: "(fail) one broken test",
    };
  });
  await act(async () => boxes()[0]?.click());
  expect(asked).toEqual([["b1", "check test"]]);
  expect(part("failed-test")?.textContent).toBe("one broken test");
  expect(part("step-gate")?.textContent).toBe("test");
  expect(part("step-cause")?.textContent).toBe("code");
  expect(boxes()[0]?.getAttribute("aria-pressed")).toBe("true");
  // A second click closes the details.
  await act(async () => boxes()[0]?.click());
  expect(part("step-details")).toBeNull();
});

test("a click on the grader box shows each card's score and comment", async () => {
  const pass = tab(1, [step("grader", 0, 5, "red")]);
  await draw([pass], pass, async () => ({
    step: "grader",
    state: "failed",
    grade: {
      lines: [
        { id: "a", label: "card a", score: 2, gap: "does it wrong", pass: false },
        { id: "b", label: "card b", score: 5, gap: "", pass: true },
      ],
      missing: ["c"],
    },
  }));
  await act(async () => boxes()[0]?.click());
  const lines = [...host.querySelectorAll('[data-part="grade-line"]')];
  expect(lines.map((l) => l.querySelector('[data-part="grade-score"]')?.textContent)).toEqual([
    "2/5",
    "5/5",
  ]);
  expect(lines[0]?.querySelector('[data-part="grade-comment"]')?.textContent).toBe("does it wrong");
  expect(lines[1]?.querySelector('[data-part="grade-comment"]')).toBeNull();
  expect(part("grade-missing")?.textContent).toBe("c: no verdict");
});

test("a click on the review box shows the findings with severity, and an empty review says so", async () => {
  const pass = tab(1, [step("reviewer", 0, 5, "red")]);
  await draw([pass], pass, async () => ({
    step: "reviewer",
    state: "failed",
    review: {
      findings: [
        { area: "tests", severity: "HIGH", file: "a.ts", line: 4, impact: "weak", fix: "add" },
      ],
    },
  }));
  await act(async () => boxes()[0]?.click());
  expect(part("finding-severity")?.textContent).toBe("HIGH");
  expect(part("finding")?.textContent).toContain("a.ts:4");
  expect(part("finding")?.textContent).toContain("Fix: add");
  await act(async () => boxes()[0]?.click());
  await draw([pass], pass, async () => ({
    step: "reviewer",
    state: "passed",
    review: { findings: [] },
  }));
  await act(async () => boxes()[0]?.click());
  expect(part("review-none")?.textContent).toContain("nothing");
});

test("a step that cannot be read shows a failed look with a retry", async () => {
  const pass = tab(1, [step("check test", 0, 5)]);
  let calls = 0;
  await draw([pass], pass, async () => {
    calls += 1;
    if (calls === 1) throw new Error("down");
    return { step: "check test", state: "passed", output: "all green" };
  });
  await act(async () => boxes()[0]?.click());
  expect(part("step-failed")).not.toBeNull();
  const retry = part("step-failed")?.querySelector("button");
  await act(async () => retry?.click());
  expect(part("step-output")?.textContent).toBe("all green");
});
