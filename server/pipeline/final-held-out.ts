// The final held-out run: when nothing more can build or merge, the whole held-out set of the subtree
// runs once on the main line's tip. It files nothing; its steps are evidence in the digest.
// See #val-heldout-g2, #val-heldout and #val-heldout-bind-new. Each kept test it runs on the main
// line is logged under the main line's commit, so it counts as a main-line check. See #build-main-red.
import { readMainLine } from "./git";
import { runHeldOut } from "./held-out-run";
import type { FinalHeldOut, HeldOutEvidence } from "./run-digest";
import { readSteps } from "./step-author";

export type FinalHeldOutRequest = {
  target: string;
  mapDir: string;
  /** The tickets of the run's subtree whose steps run. */
  tickets: string[];
  /** Runs one ticket's steps; the default is the held-out runner. */
  run?: typeof runHeldOut;
};

const title = (text: string) => text.split("\n")[0]?.trim() ?? "";

export async function runFinalHeldOut(request: FinalHeldOutRequest): Promise<FinalHeldOut> {
  const main = await readMainLine({ cwd: request.target });
  if (main.kind !== "found") return { ran: false, reason: "the main line cannot be read" };
  const run = request.run ?? runHeldOut;
  const evidence: HeldOutEvidence[] = [];
  for (const ticketId of request.tickets) {
    // A step that left the gate for good is never run again.
    const steps = (readSteps(request.mapDir, ticketId)?.steps ?? []).filter(
      (step) => step.left === undefined,
    );
    if (steps.length === 0) continue;
    const text = new Map(steps.map((step) => [step.id, title(step.text)]));
    try {
      const result = await run({
        target: request.target,
        commit: main.sha,
        ticketId,
        steps,
        mapDir: request.mapDir,
        run: `main-${main.sha}`,
      });
      for (const end of result.steps) {
        evidence.push({
          ticket: ticketId,
          step: end.step,
          result: end.result,
          title: text.get(end.step) ?? "",
          ...(end.reason === undefined ? {} : { reason: end.reason }),
        });
      }
    } catch (error) {
      for (const step of steps) {
        evidence.push({
          ticket: ticketId,
          step: step.id,
          result: "not-run",
          title: title(step.text),
          reason: `the run broke: ${(error as Error).message}`,
        });
      }
    }
  }
  return { ran: true, commit: main.sha, evidence };
}
