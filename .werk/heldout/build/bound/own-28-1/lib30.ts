// Helpers of the held-out steps of build/30: a planned subtree with a chosen Makefile, and a scripted agent.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../server/board/store";
import { type Ctx, setup } from "./lib-bind";
import { agents, makesFile, ticketText } from "./lib27";

export { boardEvents, cleanup, git } from "./lib-bind";
export type { Ctx } from "./lib-bind";
export { agents, makesFile, runToEnd, ticketText, until } from "./lib27";

/** A project with a target repository whose Makefile is `makefile` and the planned tickets of subtree app. */
export async function plan30(
  prefix: string,
  makefile: string,
  tickets: { n: number; text: string }[],
  builder: object[] = makesFile,
): Promise<Ctx> {
  const c = await setup(prefix, { tickets: [], makefile });
  agents(c, builder);
  const board = await openBoard(c.map);
  const folder = join(c.map, "plans", "app", "tickets");
  mkdirSync(folder, { recursive: true });
  for (const t of tickets) {
    board.write([{ type: "ticket_planned", id: `app/${t.n}`, title: "A ticket", blocked_by: [] }]);
    writeFileSync(join(folder, `0${t.n}-ticket.md`), t.text);
  }
  return c;
}

export const EXHAUSTED_LINE = "sh: fork: no processes left";
