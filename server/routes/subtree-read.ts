// The subtree read: the run state of one subtree, for the hero of its map card. It changes nothing,
// so it carries no token. The board line reads the same state inside the board. See #ui-build-resume.
import { openBoard } from "../board/store";
import { subtreeState } from "../board/subtree-run";
import type { Route } from "./route";

const PREFIX = "/api/subtree/";

export const subtreeRead: Route = {
  path: PREFIX,
  matches: (pathname) => pathname.startsWith(PREFIX),
  async handle(req, ctx) {
    let id: string;
    try {
      id = decodeURIComponent(new URL(req.url).pathname.slice(PREFIX.length));
    } catch {
      return Response.json({ error: "the id is not valid" }, { status: 400 });
    }
    const store = await openBoard(ctx.store.dir);
    const { map } = ctx.read();
    const state = subtreeState(store.read().board, (card) => map.nodes.get(card)?.parent, id);
    return Response.json(state, { headers: { "cache-control": "no-store" } });
  },
};
