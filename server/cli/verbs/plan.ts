// Plans a decided subtree: checks the run guard and the scope, runs the spec writer and the ticket writer,
// proposes their answers and places the tickets. See #agents-cli-plan, #plan-stage and #build-run-guard. Exit 0 when every check passes, 1 when a check fails, 2 when the plan stops.
import { openBoard } from "../../board/store";
import { runGuard } from "../../pipeline/run-guard";
import { takeStamp } from "../../pipeline/stamp";
import { planRun, runSpecStage, Stop } from "../../plan/spec-stage";
import { runTicketStage } from "../../plan/ticket-stage";
import { Refused, register } from "../registry";

const DEFAULT_TIMEOUT = 600;
const DEFAULT_SILENCE = 60;

/** A cap in whole seconds, or undefined when the text is not a number of 1 or more. */
function seconds(text: string | undefined, fallback: number): number | undefined {
  if (text === undefined) return fallback;
  const value = Number(text);
  return Number.isInteger(value) && value >= 1 ? value : undefined;
}

register({
  verb: "plan",
  summary:
    "Plan a decided subtree: check its scope, run the spec writer and the ticket writer, propose their answers as ghost cards and place the tickets on the board; --timeout caps a writer's seconds (600), --silence its seconds without output (60); exit 1 when a check fails, 2 when the plan stops",
  positionals: [{ name: "subtree", kind: "id" }],
  flags: [
    { name: "timeout", kind: "text" },
    { name: "silence", kind: "text" },
  ],
  async run(call, io, ctx) {
    const subtree = call.positionals.subtree as string;
    const timeout = seconds(call.flags.timeout, DEFAULT_TIMEOUT);
    const silence = seconds(call.flags.silence, DEFAULT_SILENCE);
    if (timeout === undefined || silence === undefined) {
      throw new Refused("plan: --timeout and --silence are whole numbers of seconds, 1 or more");
    }
    const store = await openBoard(ctx.map.dir);
    const board = store.read().board;
    const { map } = ctx.read();
    const blocked = runGuard(board, (id) => map.nodes.get(id)?.parent, subtree);
    if (blocked !== undefined) {
      io.err(`plan: ${blocked}`);
      return 2;
    }
    const plan = planRun(subtree);
    store.write([
      { type: "plan_started", plan, subtree, pid: process.pid, stamp: takeStamp(ctx.map.dir) },
    ]);
    const step = (name: string) => store.write([{ type: "plan_stepped", plan, step: name }]);
    const end = (how: string, reason: string) =>
      store.write([{ type: "plan_ended", plan, how, reason }]);
    try {
      step("spec writer");
      const spec = await runSpecStage({
        subtree,
        map: ctx.map,
        board,
        timeout,
        silence,
        say: io.out,
      });
      step("ticket writer");
      const tickets = await runTicketStage({
        subtree,
        plan,
        step,
        map: ctx.map,
        scope: spec.scope,
        spec: spec.spec,
        timeout,
        silence,
        say: io.out,
      });
      for (const line of [...tickets.failures, ...tickets.report]) io.out(line);
      if (tickets.failures.length === 0) end("ok", "the tickets are placed and every check passed");
      else end("failed", tickets.failures.slice(0, 3).join("; "));
      return tickets.failures.length === 0 ? 0 : 1;
    } catch (error) {
      if (!(error instanceof Stop)) {
        end("failed", error instanceof Error ? error.message || "the plan broke" : String(error));
        throw error;
      }
      end("stopped", error.message);
      io.err(error.message);
      return 2;
    }
  },
});
