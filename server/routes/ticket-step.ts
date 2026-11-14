// The read of one step of a ticket's pass, for the click on a box: its issues or failed tests, its grade
// lines or findings, and for a red step its gate and cause. It changes nothing, so it carries no token.
// See #ui-board-pipeline.
import { existsSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { stepDetail } from "../board/step-detail";
import { openBoard } from "../board/store";
import { openPipelineLog } from "../pipeline/log";
import { tail } from "./log-tail";
import type { Route } from "./route";

export const TICKET_STEP_PREFIX = "/api/ticket-step/";

export const ticketStep: Route = {
  path: TICKET_STEP_PREFIX,
  matches: (pathname) => pathname.startsWith(TICKET_STEP_PREFIX),
  async handle(req, ctx) {
    const url = new URL(req.url);
    let id: string;
    try {
      id = decodeURIComponent(url.pathname.slice(TICKET_STEP_PREFIX.length));
    } catch {
      return Response.json({ error: "the id is not valid" }, { status: 400 });
    }
    const run = url.searchParams.get("run") ?? "";
    const stepId = url.searchParams.get("step") ?? "";
    const { board } = (await openBoard(ctx.store.dir)).read();
    if (board.builds?.[run]?.ticket !== id) {
      return Response.json({ error: `no build ${run} of ticket ${id}` }, { status: 404 });
    }
    const step = openPipelineLog(ctx.store.dir)
      .read()
      .steps.find((s) => s.run === run && s.stepId === stepId);
    if (!step) return Response.json({ error: `no step ${stepId} in ${run}` }, { status: 404 });
    const record = (board.passLog ?? []).find((p) => p.build === run && p.pass === step.pass);
    // The detail file sits beside the log; a name that leaves the folder is never read.
    const root = resolve(ctx.store.dir);
    const file = step.detail === undefined ? undefined : resolve(join(root, step.detail));
    const output = file?.startsWith(root + sep) && existsSync(file) ? tail(file) : undefined;
    return Response.json(
      stepDetail({
        step,
        ...(record ? { record } : {}),
        ...(output === undefined ? {} : { output }),
      }),
      {
        headers: { "cache-control": "no-store" },
      },
    );
  },
};
