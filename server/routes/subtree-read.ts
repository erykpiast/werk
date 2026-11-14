// The subtree read: the run state of one subtree, for the hero of its map card. It changes nothing,
// so it carries no token. The board line reads the same state inside the board. See #ui-build-resume and #ui-build-button.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../board/store";
import { subtreeState } from "../board/subtree-run";
import { LOG_FILE } from "../map/store";
import { buildGate } from "../ticket/build-gate";
import { cardVersions } from "../ticket/card-version";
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
    const { board } = store.read();
    const state = subtreeState(board, (card) => map.nodes.get(card)?.parent, id);
    const done = [...board.tickets.values()].filter((t) => t.column === "done");
    const versions = cardVersions(readFileSync(join(ctx.store.dir, LOG_FILE), "utf8"));
    const build = buildGate(map, done, versions, id);
    return Response.json(build === undefined ? state : { ...state, build }, {
      headers: { "cache-control": "no-store" },
    });
  },
};
