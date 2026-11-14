// The read of one ticket for its drawer: the brief, the relations, the live log and the decisions.
// It changes nothing, so it carries no token. See #ui-board-drawer and #pipe-builder-running.
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from "node:fs";
import { join } from "node:path";
import { type LogLine, summariseLog } from "../board/log-line";
import { sessionLogPath } from "../board/running";
import { liveStage } from "../board/status-line";
import { openBoard } from "../board/store";
import { ticketDetail } from "../board/ticket-detail";
import { boardView } from "../board/view";
import { openPipelineLog } from "../pipeline/log";
import { findTicketFile } from "../ticket/files";
import type { Route } from "./route";

export const TICKET_READ_PREFIX = "/api/ticket/";

/** The drawer shows the last lines of a session log, and the file is read from its end. */
const LOG_LINES = 200;
const TAIL_BYTES = 256 * 1024;

/** The end of a file's text, read from its end; empty when the file is not there. */
function tail(path: string): string {
  if (!existsSync(path)) return "";
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const buffer = Buffer.alloc(size - start);
    readSync(fd, buffer, 0, buffer.length, start);
    const text = buffer.toString("utf8");
    // A read that starts inside a line drops the broken first line.
    return start === 0 ? text : text.slice(text.indexOf("\n") + 1);
  } finally {
    closeSync(fd);
  }
}

/** The ticket's file in its subtree's plan folder, as text; undefined when none holds it. */
function ticketText(mapDir: string, id: string): string | undefined {
  const slash = id.lastIndexOf("/");
  const number = Number(id.slice(slash + 1));
  if (slash < 1 || !Number.isInteger(number)) return undefined;
  const file = findTicketFile(join(mapDir, "plans", id.slice(0, slash), "tickets"), number);
  return file === undefined ? undefined : readFileSync(file, "utf8");
}

export const ticketRead: Route = {
  path: TICKET_READ_PREFIX,
  matches: (pathname) => pathname.startsWith(TICKET_READ_PREFIX),
  async handle(req, ctx) {
    let id: string;
    try {
      id = decodeURIComponent(new URL(req.url).pathname.slice(TICKET_READ_PREFIX.length));
    } catch {
      return Response.json({ error: "the id is not valid" }, { status: 400 });
    }
    const store = await openBoard(ctx.store.dir);
    const { board } = store.read();
    const ticket = board.tickets.get(id);
    if (!ticket) {
      return Response.json({ error: `no ticket ${id} is on the board` }, { status: 404 });
    }
    const running = boardView(board).tickets.find((t) => t.id === id)?.running ?? false;
    let log: LogLine[] | undefined;
    if (ticket.column === "building") {
      const session = Object.values(board.sessions ?? {})
        .filter((s) => s.ticket === id)
        .pop();
      log = session
        ? summariseLog(tail(sessionLogPath(ctx.store.dir, session.log))).slice(-LOG_LINES)
        : [];
    }
    let stage: string | undefined;
    if (ticket.column === "building") {
      const live = Object.entries(board.builds ?? {})
        .filter(([, build]) => build.ticket === id)
        .at(-1);
      if (live && live[1].ended === undefined) {
        stage = liveStage(openPipelineLog(ctx.store.dir).read().steps, live[0]);
      }
    }
    const detail = ticketDetail({
      steps: openPipelineLog(ctx.store.dir).read().steps,
      board,
      map: ctx.read().map,
      id,
      ticketText: ticketText(ctx.store.dir, id),
      running,
      ...(stage ? { stage } : {}),
      ...(log ? { log } : {}),
    });
    return Response.json(detail, { headers: { "cache-control": "no-store" } });
  },
};
