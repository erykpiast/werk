// Prints one card. See #agents-cli-read.

import { formatOps, inlineDiff } from "../../map/block-diff";
import { basisState } from "../../map/decide";
import type { MapState, Node } from "../../map/fold";
import { isHeld } from "../../map/held";
import { marksOf } from "../../map/marks";
import { isPostponed, pausedOf } from "../../map/pause";
import { outMessage } from "../../map/removal";
import { formatRollup, rollup } from "../../map/rollup";
import { threadOf } from "../../map/thread";
import { traceLines } from "../../map/trace";
import { failingBasis } from "../../map/waiting";
import { Refused, register } from "../registry";

/** The first real card that refines no other: the top card that the map holds first. */
export function firstCard(map: MapState): Node | undefined {
  for (const node of map.nodes.values()) {
    if (node.kind === "card" && !node.ghost && node.parent === undefined) return node;
  }
  return undefined;
}

/** One line per link of the node, each with its reason under it and a held mark. */
function linkLines(map: MapState, node: Node): string[] {
  const lines: string[] = [];
  const marks = marksOf(map, node.id);
  const line = (arrow: string, type: string, other: string, why: string, held: boolean) => {
    const flag = marks.find(
      (mark) => mark.link.type === type && mark.link.from === node.id && mark.link.to === other,
    );
    const flagged = flag === undefined || arrow === "<-" ? "" : ` (reopened ${flag.reason})`;
    lines.push(`  ${arrow} ${type} #${other}${held ? " (held)" : ""}${flagged}`);
    if (why !== "") lines.push(`      why: ${why}`);
  };
  if (node.parent !== undefined) {
    line("->", "refines", node.parent, "", isHeld(map, node.id, node.parent));
  }
  for (const child of map.nodes.values()) {
    if (child.parent !== node.id) continue;
    line("<-", "refines", child.id, "", isHeld(map, child.id, node.id));
    if (child.kind === "card" && !child.ghost)
      lines.push(`      rollup: ${formatRollup(rollup(map, child.id))}`);
  }
  for (const link of map.links) {
    const held = isHeld(map, link.from, link.to);
    if (link.from === node.id) line("->", link.type, link.to, link.why, held);
    if (link.to === node.id) line("<-", link.type, link.from, link.why, held);
  }
  return lines;
}

/** The words of a card's options, excerpts and sources. See #agents-cli-show-proof. */
function proofLines(map: MapState, node: Node): string[] {
  if (node.kind !== "card") return [];
  const options: Node[] = [];
  const sources: Node[] = [];
  const excerpts: Node[] = [];
  for (const link of map.links) {
    if (link.type === "alternative_to" && link.to === node.id) {
      const other = map.nodes.get(link.from);
      if (other?.kind === "option") options.push(other);
    } else if (link.type === "supported_by" && link.from === node.id) {
      const other = map.nodes.get(link.to);
      if (other?.kind === "source") sources.push(other);
      if (other?.kind === "excerpt") excerpts.push(other);
    }
  }
  const lines: string[] = [];
  const proposed = (n: Node) => (n.ghost ? " (proposed)" : "");
  if (options.length > 0) {
    lines.push("", "Options");
    for (const o of options) {
      lines.push(`  ${o.id}${proposed(o)}  ${o.title}`);
      lines.push(`    why not: ${o.whyNot ?? ""}`);
    }
  }
  if (excerpts.length > 0) {
    lines.push("", "Say");
    for (const e of excerpts) {
      lines.push(`  ${e.id}${proposed(e)}  ${e.quote?.speaker ?? "?"}: "${e.quote?.words ?? ""}"`);
    }
  }
  if (sources.length > 0) {
    lines.push("", "Ev");
    for (const s of sources) {
      lines.push(`  ${s.id}${proposed(s)}  ${s.title}`);
      lines.push(`    finding: ${s.finding ?? ""}`);
    }
  }
  return lines;
}

/** The pending change as one inline diff: removed text in [- -] and added text in {+ +}. */
function pendingLines(map: MapState, node: Node): string[] {
  const pending = node.pending;
  if (pending === undefined) return [];
  if (pending.removal !== undefined) {
    const how = pending.removal.reparent
      ? "with its children lifted to its parent"
      : "with its subtree";
    return [
      "",
      `pending removal: accepting takes #${node.id} out of the map ${how}; a restore brings it back`,
    ];
  }
  const lines = ["", "pending change: accepting applies it; discarding drops it"];
  const field = (label: string, old: string | undefined, next: string | undefined) => {
    if (next !== undefined) lines.push(`  ${label}: ${inlineDiff(old, next)}`);
  };
  field("title", node.title, pending.title);
  field("why", node.why, pending.why);
  field("who", node.who, pending.who);
  field("no basis", node.noBasis, pending.noBasis);
  field("unchallenged", node.unchallenged, pending.unchallenged);
  for (const [target, next] of Object.entries(pending.links ?? {})) {
    const old = map.links.find(
      (l) => l.type === "depends_on" && l.from === node.id && l.to === target,
    )?.why;
    field(`link to #${target} why`, old, next);
  }
  if (pending.ops !== undefined) {
    lines.push(
      "  body:",
      ...formatOps(pending.ops).map((text) => (text === "" ? "" : `    ${text}`)),
    );
  }
  return lines;
}

export function formatCard(map: MapState, node: Node): string {
  const lines = [
    `#${node.id} ${node.title}`,
    `status: ${node.ghost ? "proposed" : node.status}`,
    `why: ${node.why}`,
  ];
  const facts: [string, string | undefined][] = [
    ["who", node.who],
    ["no basis", node.noBasis],
    ["unchallenged", node.unchallenged],
    ["why not", node.whyNot],
    ["url", node.url],
    ["finding", node.finding],
  ];
  for (const [label, value] of facts) if (value !== undefined) lines.push(`${label}: ${value}`);
  if (node.parent !== undefined) lines.push(`under: #${node.parent}`);
  if (node.kind === "card" && !node.ghost)
    lines.push(`rollup: ${formatRollup(rollup(map, node.id))}`);
  if (node.body !== "") lines.push("", node.body);
  lines.push(...pendingLines(map, node));
  const kill = node.kill ?? [];
  if (kill.length > 0) {
    lines.push("", "kill criteria:");
    for (const [index, c] of kill.entries()) {
      const words = Object.entries(c.words).map(([k, v]) => `${k}=${v}`);
      if (c.fallback !== undefined) words.push(`fallback=#${c.fallback}`);
      lines.push(
        `  ${index + 1}. [${c.state}] ${c.form}${words.length > 0 ? ` ${words.join(" ")}` : ""}`,
      );
      if (c.detail !== undefined) lines.push(`      detail: ${c.detail}`);
    }
  }
  const marks = [...marksOf(map, node.id), ...pausedOf(map, node.id)];
  if (isPostponed(map, node.id))
    lines.push("", "postponed: this card waits; deciding it again resumes it");
  if (marks.length > 0) {
    lines.push("", "marks:");
    for (const mark of marks) lines.push(...traceLines(mark).map((text) => `  ${text}`));
  }
  const basis = node.ghost || node.status === "decided" ? [] : failingBasis(map, node.id);
  if (node.kind === "card" && marks.length === 0 && basis.length > 0) {
    const waits = basis.map((target) => `#${target} (${basisState(map, target)})`);
    lines.push("", `waiting: waits for ${waits.join(", ")}`);
  }
  const links = linkLines(map, node);
  if (links.length > 0) lines.push("", "links:", ...links);
  lines.push(...proofLines(map, node));
  const thread = threadOf(map, node.id);
  if (thread.length > 0) {
    lines.push("", "thread:");
    for (const item of thread) {
      lines.push(
        item.kind === "marker"
          ? "  | proposed again"
          : `  ${item.note.seq} ${item.note.by}: ${item.note.text}`,
      );
    }
  }
  return lines.join("\n");
}

register({
  verb: "show",
  summary: "Print one card; with no id, the first real card that refines no other",
  positionals: [{ name: "id", kind: "id", optional: true }],
  run(call, io, ctx) {
    const { map } = ctx.read();
    const id = call.positionals.id;
    const node = id === undefined ? firstCard(map) : map.nodes.get(id);
    if (!node && id !== undefined && outMessage(map, id) !== undefined) {
      throw new Refused(outMessage(map, id) as string);
    }
    if (!node) throw new Refused(id === undefined ? "the map has no card" : `no node ${id}`);
    io.out(formatCard(map, node));
    return 0;
  },
});
