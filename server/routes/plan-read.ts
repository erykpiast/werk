// The read of one plan for its drawer: the writers' logs, the final held-out log, the spec, the tickets and
// how the plan ended. It changes nothing and returns only what the board read and the ticket read already
// allow, so it carries no token. See #ui-board-plan.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { summariseLog } from "../board/log-line";
import { plannedSubtrees } from "../board/plan-card";
import { planDetail } from "../board/plan-detail";
import { sessionLogPath } from "../board/running";
import { openBoard } from "../board/store";
import { openPipelineLog } from "../pipeline/log";
import { LOG_LINES, tail } from "./log-tail";
import type { Route } from "./route";

export const PLAN_READ_PREFIX = "/api/plan/";

export const planRead: Route = {
  path: PLAN_READ_PREFIX,
  matches: (pathname) => pathname.startsWith(PLAN_READ_PREFIX),
  async handle(req, ctx) {
    let subtree: string;
    try {
      subtree = decodeURIComponent(new URL(req.url).pathname.slice(PLAN_READ_PREFIX.length));
    } catch {
      return Response.json({ error: "the subtree is not valid" }, { status: 400 });
    }
    const { board } = (await openBoard(ctx.store.dir)).read();
    if (!plannedSubtrees(board).includes(subtree)) {
      return Response.json({ error: `no plan of ${subtree} is on the board` }, { status: 404 });
    }
    const folder = join(ctx.store.dir, "plans", subtree);
    const specFile = join(folder, "spec.md");
    const ticketFolder = join(folder, "tickets");
    const files = existsSync(ticketFolder)
      ? readdirSync(ticketFolder)
          .filter((name) => name.endsWith(".md"))
          .map((name) => ({ name, text: readFileSync(join(ticketFolder, name), "utf8") }))
      : [];
    const detail = planDetail({
      board,
      steps: openPipelineLog(ctx.store.dir).read().steps,
      subtree,
      ...(existsSync(specFile) ? { spec: readFileSync(specFile, "utf8") } : {}),
      files,
      readLog: (stepId) =>
        summariseLog(
          tail(sessionLogPath(ctx.store.dir, join("sessions", `${stepId}.jsonl`))),
        ).slice(-LOG_LINES),
    });
    return Response.json(detail, { headers: { "cache-control": "no-store" } });
  },
};
