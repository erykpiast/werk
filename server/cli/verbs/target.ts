// Sets or prints the project's target repository. See #agents-cli-target and #build-target.
import { openBoard } from "../../board/store";
import { checkTarget } from "../../pipeline/target-check";
import { Refused, register } from "../registry";

register({
  verb: "target",
  summary: "Set the project's target repository, or print it when no path is given",
  positionals: [{ name: "path", kind: "text", optional: true }],
  async run(call, io, ctx) {
    const board = await openBoard(ctx.map.dir);
    const path = call.positionals.path;
    if (path === undefined) {
      const { board: folded, setAside } = board.read();
      for (const { line, rule } of setAside) io.out(`warning: board log line ${line}: ${rule}`);
      io.out(folded.target === undefined ? "no target is set" : `target: ${folded.target}`);
      return 0;
    }
    const checked = await checkTarget(path, ctx.map.dir);
    if (!checked.ok) throw new Refused(checked.rule);
    board.write([{ type: "target_set", path: checked.path }]);
    io.out(`target: ${checked.path}`);
    return 0;
  },
});
