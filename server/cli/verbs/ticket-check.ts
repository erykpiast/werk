// Checks a folder of ticket files against a spec and a subtree. See #agents-cli-tickets and #plan-ticket-checks.
// Exit 0 when every check passes, 1 when a check fails, 2 when the checks could not run.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { MapState } from "../../map/fold";
import { formatFailure } from "../../ticket/failure";
import { ownChecks } from "../../ticket/own-checks";
import { parseTicket, type Ticket, ticketNumber } from "../../ticket/parse";
import { setChecks } from "../../ticket/set-checks";
import { specStories } from "../../ticket/spec";
import { register } from "../registry";

/** The decided real cards of a subtree: the card itself and everything below it through refines links. */
function decidedCards(map: MapState, root: string): string[] {
  const order = [root];
  for (let i = 0; i < order.length; i++) {
    for (const node of map.nodes.values()) {
      if (node.parent === order[i] && !order.includes(node.id)) order.push(node.id);
    }
  }
  return order.filter((id) => {
    const node = map.nodes.get(id);
    return node !== undefined && node.kind === "card" && !node.ghost && node.status === "decided";
  });
}

register({
  verb: "ticket check",
  summary:
    "Check a folder of ticket files against a spec and a subtree; exit 0 pass, 1 failed check, 2 broken call",
  positionals: [{ name: "folder", kind: "text" }],
  flags: [
    { name: "spec", kind: "text", required: true },
    { name: "subtree", kind: "id", required: true },
  ],
  run(call, io, ctx) {
    const folder = resolve(call.positionals.folder as string);
    const specPath = resolve(call.flags.spec as string);
    const root = call.flags.subtree as string;
    if (!existsSync(folder) || !statSync(folder).isDirectory()) {
      io.err(`ticket check: no folder ${folder}`);
      return 2;
    }
    if (!existsSync(specPath) || !statSync(specPath).isFile()) {
      io.err(`ticket check: no spec file ${specPath}`);
      return 2;
    }
    const stories = specStories(readFileSync(specPath, "utf8"));
    if (stories === undefined) {
      io.err(`ticket check: the spec ${specPath} has no user stories heading`);
      return 2;
    }
    const { map } = ctx.read();
    if (!map.nodes.has(root)) {
      io.err(`ticket check: no card ${root}`);
      return 2;
    }

    const files = readdirSync(folder)
      .filter((file) => file.endsWith(".md"))
      .sort();
    const tickets = files.map((file) =>
      parseTicket(file, readFileSync(join(folder, file), "utf8")),
    );
    const numbered = new Map<number, number>();
    for (const t of tickets) {
      const n = ticketNumber(t.name);
      if (n !== undefined) numbered.set(n, (numbered.get(n) ?? 0) + 1);
    }

    const lines: string[] = [];
    const passed: Ticket[] = [];
    for (const t of tickets) {
      const failures = ownChecks(t);
      const n = ticketNumber(t.name);
      if (n !== undefined && (numbered.get(n) ?? 0) > 1) {
        failures.push({
          ticket: t.name,
          check: "number",
          field: "file name",
          detail: `another ticket file has the number ${n}`,
        });
      }
      for (const f of failures) lines.push(formatFailure(f));
      if (failures.length === 0) passed.push(t);
    }
    for (const f of setChecks({ tickets: passed, cards: decidedCards(map, root), stories })) {
      lines.push(formatFailure(f));
    }
    if (lines.length === 0) {
      io.out(`ticket check: ${tickets.length} tickets pass`);
      return 0;
    }
    for (const line of lines) io.out(line);
    return 1;
  },
});
