// The Stop route: the stop control of a plan card. It is a write with the server's token and ends the
// process group of the subtree's live plan or run process. See #ui-board-plan and #proj-serve-trust.
import { openBoard } from "../board/store";
import { stopSubtree } from "../pipeline/run-stop";
import type { Route } from "./route";

const PREFIX = "/api/subtree-stop/";

export const subtreeStop: Route = {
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
    const refused = stopSubtree(store.read().board, subtree);
    if (refused !== undefined) return Response.json({ error: refused }, { status: 409 });
    return Response.json({ ok: true });
  },
};
