// The Build route: the press on a decided map card. It is a write with the server's token, goes through
// the run guard and the target check as Resume and Restart do, and starts the plan with its run as one
// detached process. See #ui-build-button, #build-run-guard and #proj-serve-trust.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../board/store";
import { subtreeState } from "../board/subtree-run";
import { LOG_FILE } from "../map/store";
import { projectOf, spawnRun } from "../pipeline/run-spawn";
import { buildGate } from "../ticket/build-gate";
import { cardVersions } from "../ticket/card-version";
import type { Route } from "./route";

const PREFIX = "/api/subtree-build/";

export const subtreeBuild: Route = {
  path: PREFIX,
  matches: (pathname) => pathname.startsWith(PREFIX),
  write: true,
  async handle(req, ctx) {
    if (req.method !== "POST") return new Response("use POST", { status: 405 });
    let subtree: string;
    try {
      subtree = decodeURIComponent(new URL(req.url).pathname.slice(PREFIX.length));
    } catch {
      return Response.json({ error: "the id is not valid" }, { status: 400 });
    }
    const store = await openBoard(ctx.store.dir);
    const board = store.read().board;
    const { map } = ctx.read();
    const state = subtreeState(board, (id) => map.nodes.get(id)?.parent, subtree);
    if (state.blocked !== undefined) {
      const where = state.blocked.same ? "this subtree" : `the ancestor ${state.blocked.subtree}`;
      return Response.json(
        { error: `a run is in progress on ${where}: run ${state.blocked.run}` },
        { status: 409 },
      );
    }
    const done = [...board.tickets.values()].filter((t) => t.column === "done");
    const versions = cardVersions(readFileSync(join(ctx.store.dir, LOG_FILE), "utf8"));
    const gate = buildGate(map, done, versions, subtree);
    if (gate === undefined) {
      return Response.json({ error: `${subtree} is not a decided card` }, { status: 409 });
    }
    if (!gate.enabled) {
      const names = gate.blockers.map((b) => `#${b.id}`).join(", ");
      return Response.json(
        { error: `${subtree} cannot be built until these are decided: ${names}` },
        { status: 409 },
      );
    }
    if (state.unfinished > 0) {
      return Response.json(
        { error: `${subtree} has unfinished tickets; resume or restart them instead` },
        { status: 409 },
      );
    }
    if (board.target === undefined) {
      return Response.json(
        { error: "no target is set; set one first with the target command" },
        { status: 409 },
      );
    }
    const refused = await spawnRun({
      kind: "build",
      subtree,
      projectDir: projectOf(ctx.store.dir),
    });
    if (refused !== undefined) return Response.json({ error: refused }, { status: 409 });
    return Response.json({ ok: true });
  },
};
