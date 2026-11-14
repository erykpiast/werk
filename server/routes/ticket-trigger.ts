// The trigger route: the trigger icon of a ready ticket's card. See #ui-board-control and #build-run-only.
// It moves one ready ticket into building, the same move as a drag, and only inside a run in progress.

import { subtreeOf } from "../board/plan-card";
import { processAlive } from "../board/running";
import { openBoard } from "../board/store";
import { moveRule } from "../board/ticket-moves";
import { WriteRefused } from "../map/store";
import type { Route } from "./route";

const PREFIX = "/api/ticket-trigger/";

export const ticketTrigger: Route = {
  path: PREFIX,
  matches: (pathname) => pathname.startsWith(PREFIX),
  write: true,
  async handle(req, ctx) {
    if (req.method !== "POST") return new Response("use POST", { status: 405 });
    let id: string;
    try {
      id = decodeURIComponent(new URL(req.url).pathname.slice(PREFIX.length));
    } catch {
      return Response.json({ error: "the id is not valid" }, { status: 400 });
    }
    const store = await openBoard(ctx.store.dir);
    const board = store.read().board;
    const ticket = board.tickets.get(id);
    if (ticket === undefined) {
      return Response.json({ error: `no ticket ${id} is on the board` }, { status: 404 });
    }
    const rule = ticket.archived
      ? "an archived ticket does not build"
      : moveRule(ticket.column, "building");
    if (rule !== undefined) return Response.json({ error: rule }, { status: 409 });
    const subtree = subtreeOf(id);
    const running = Object.values(board.runs ?? {}).some(
      (run) => run.subtree === subtree && run.ended === undefined && processAlive(run.pid),
    );
    if (!running) {
      return Response.json(
        { error: "a ticket builds only inside a run in progress" },
        { status: 409 },
      );
    }
    try {
      store.write([
        {
          type: "ticket_moved",
          id,
          to: "building",
          reason: "triggered from the board",
          actor: "you",
        },
      ]);
    } catch (error) {
      if (error instanceof WriteRefused)
        return Response.json({ error: error.message }, { status: 409 });
      throw error;
    }
    return Response.json({ ok: true });
  },
};
