// The board read: the folded board with each ticket's running state. It changes nothing, so it
// carries no token. See #ui-board-columns and #pipe-builder-running.
import { openBoard } from "../board/store";
import { boardView } from "../board/view";
import type { Route } from "./route";

export const boardRead: Route = {
  path: "/api/board",
  async handle(_req, ctx) {
    const store = await openBoard(ctx.store.dir);
    return Response.json(
      boardView(store.read().board, undefined, (id) => ctx.read().map.nodes.get(id)?.parent),
      {
        headers: { "cache-control": "no-store" },
      },
    );
  },
};
