// The Resume and Restart routes: the controls of a subtree's map card and board line. Both are writes
// with the server's token and go through the run guard before a process starts. See #ui-build-resume,
// #build-run-guard and #proj-serve-trust.
import { openBoard } from "../board/store";
import { subtreeState } from "../board/subtree-run";
import { projectOf, spawnRun } from "../pipeline/run-spawn";
import type { Route } from "./route";

function route(verb: "resume" | "restart"): Route {
  const prefix = `/api/subtree-${verb}/`;
  return {
    path: prefix,
    matches: (pathname) => pathname.startsWith(prefix),
    write: true,
    async handle(req, ctx) {
      if (req.method !== "POST") return new Response("use POST", { status: 405 });
      let subtree: string;
      try {
        subtree = decodeURIComponent(new URL(req.url).pathname.slice(prefix.length));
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
      if (state.unfinished === 0) {
        return Response.json(
          { error: `${subtree} has no unfinished ticket to ${verb}` },
          { status: 409 },
        );
      }
      if (board.target === undefined) {
        return Response.json(
          { error: "no target is set; set one first with the target command" },
          { status: 409 },
        );
      }
      const refused = await spawnRun({ kind: verb, subtree, projectDir: projectOf(ctx.store.dir) });
      if (refused !== undefined) return Response.json({ error: refused }, { status: 409 });
      return Response.json({ ok: true });
    },
  };
}

export const subtreeResume = route("resume");
export const subtreeRestart = route("restart");
