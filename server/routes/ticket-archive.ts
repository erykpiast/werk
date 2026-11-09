// The archive route: the Archive button of a ticket's drawer. See #ui-board-drawer, #ui-board-control
// and #pipe-ticket-moves. It ends a ready, blocked or building ticket, as the command line does.
import { openBoard } from "../board/store";
import { WriteRefused } from "../map/store";
import type { Route } from "./route";

const PREFIX = "/api/ticket-archive/";

export const ticketArchive: Route = {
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
    if (!store.read().board.tickets.has(id)) {
      return Response.json({ error: `no ticket ${id} is on the board` }, { status: 404 });
    }
    try {
      store.write([
        { type: "ticket_archived", id, reason: "archived from the board", actor: "you" },
      ]);
    } catch (error) {
      if (error instanceof WriteRefused)
        return Response.json({ error: error.message }, { status: 409 });
      throw error;
    }
    return Response.json({ ok: true });
  },
};
