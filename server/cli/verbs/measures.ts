// Prints the measures of a run digest on request. See #build-run-digest, #build-arbiter-count,
// #build-main-red and #build-ticket-passes. The measures are folds of the pipeline and board logs.
import { openBoard } from "../../board/store";
import { openPipelineLog } from "../../pipeline/log";
import { passMeasureLines, passMeasuresOf } from "../../pipeline/pass-measures";
import { measureLines, measuresOf } from "../../pipeline/run-measures";
import { storiesReader } from "../../pipeline/ticket-stories";
import { register } from "../registry";

register({
  verb: "measures",
  summary:
    "Print the digest measures of the whole project: arbiter starts, main-line reds, money line and passes per story",
  async run(_call, io, ctx) {
    const board = await openBoard(ctx.map.dir);
    const folded = board.read().board;
    const steps = openPipelineLog(ctx.map.dir).read().steps;
    const measures = measuresOf({ board: folded, steps, stories: storiesReader(ctx.map.dir) });
    for (const line of measureLines(measures)) io.out(line);
    for (const line of passMeasureLines(passMeasuresOf(folded, steps))) io.out(line);
    return 0;
  },
});
