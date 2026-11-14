// Plans a decided subtree: checks the run guard and the scope, runs the spec writer and proposes its
// answers. See #agents-cli-plan, #plan-stage and #build-run-guard. Every stop exits 2.
import { openBoard } from "../../board/store";
import { runGuard } from "../../pipeline/run-guard";
import { runSpecStage, Stop } from "../../plan/spec-stage";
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
    "Plan a decided subtree: check its scope, run the spec writer and propose its answers as ghost cards; --timeout caps a writer's seconds (600), --silence its seconds without output (60); exit 2 when the plan stops",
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
    const board = (await openBoard(ctx.map.dir)).read().board;
    const { map } = ctx.read();
    const blocked = runGuard(board, (id) => map.nodes.get(id)?.parent, subtree);
    if (blocked !== undefined) {
      io.err(`plan: ${blocked}`);
      return 2;
    }
    try {
      await runSpecStage({ subtree, map: ctx.map, board, timeout, silence, say: io.out });
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      io.err(error.message);
      return 2;
    }
    return 0;
  },
});
