// Helpers of the held-out tests of the measures command (ui-board/11): a project copied from the base whose
// board log and pipeline log hold scripted builds, and a run of this checkout's own `measures` command.
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { project } from "./lib";

export { assert, check } from "./lib";

type Gate = { kind: string; name?: string };
export type Pass = { result: "green" | "red" | "stopped"; gate?: Gate; cls?: string; stoppedBy?: string };
export type Build = { passes: Pass[]; ended: string };

export const red = (name: string, cls = "code"): Pass => ({ result: "red", gate: { kind: "check", name }, cls });
export const green = (): Pass => ({ result: "green" });

/** A project whose logs hold the builds, one ticket each: app/1, app/2, ... */
export function withBuilds(builds: Build[], pipeline: object[] = []) {
  const p = project();
  const events: object[] = [];
  builds.forEach((b, i) => {
    const id = `app/${i + 1}`;
    events.push({ type: "ticket_planned", id, title: `Ticket ${i + 1}` });
    events.push({ type: "build_started", id, build: `b${i + 1}`, pid: 4242, cap: 5, stamp: { commit: "abc123" } });
    b.passes.forEach((pass, at) => {
      events.push({
        type: "pass_recorded",
        build: `b${i + 1}`,
        pass: at + 1,
        result: pass.result,
        ...(pass.gate ? { gate: pass.gate } : {}),
        ...(pass.cls ? { class: pass.cls } : {}),
        ...(pass.stoppedBy ? { stoppedBy: pass.stoppedBy } : {}),
      });
    });
    events.push({ type: "build_ended", build: `b${i + 1}`, result: b.ended, reason: "scripted" });
  });
  p.append(...events);
  if (pipeline.length > 0) {
    appendFileSync(join(p.dir, ".werk", "pipeline.jsonl"), `${pipeline.map((e) => JSON.stringify(e)).join("\n")}\n`);
  }
  return p;
}

export function measures(p: ReturnType<typeof project>, verb = "measures") {
  const r = p.run(verb);
  return { ...r, lines: r.out.split("\n") };
}

export const lineOf = (lines: string[], start: string) => lines.find((l) => l.startsWith(start));
