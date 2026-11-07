// The block diff of a proposed body. See #map-proposal and #agents-cli-propose.
// A block is a run of text between blank lines outside a code fence. The proposing agent describes the
// new body as operations on the blocks of the old one; this module checks every quoted old block against
// the real body and never trusts a quote that does not match.

export type Tag = "kept" | "elaborated" | "new" | "removed";

/** One operation as the agent writes it. */
export type Op = { tag: Tag; old?: string; new?: string };

/** One operation after the check. `unmatched` marks an old that quotes no free block of the real body. */
export type ResolvedOp = { tag: Tag; old?: string; new?: string; unmatched?: true };

export type Resolved =
  | { ok: true; ops: ResolvedOp[]; body: string }
  | { ok: false; reason: string; atRisk?: string[] };

const TAGS: Tag[] = ["kept", "elaborated", "new", "removed"];

/** The blocks of a text. A fenced code block is one block, whatever blank lines it holds. */
export function splitBlocks(text: string): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let fenced = false;
  const flush = () => {
    if (current.length > 0) blocks.push(current.join("\n"));
    current = [];
  };
  for (const line of text.split("\n")) {
    if (line.trimStart().startsWith("```")) fenced = !fenced;
    if (!fenced && line.trim() === "") flush();
    else current.push(line);
  }
  flush();
  return blocks;
}

/** The body that the resolved operations spell: the kept, new and elaborated texts in order. */
export function bodyOf(ops: ResolvedOp[]): string {
  const texts: string[] = [];
  for (const op of ops) {
    if (op.tag === "kept") texts.push(op.old as string);
    else if (op.tag === "elaborated" || op.tag === "new") texts.push(op.new as string);
  }
  return texts.join("\n\n");
}

/** The first rule that the shape of one operation breaks, or undefined. */
function shapeRule(op: unknown, index: number): string | undefined {
  const at = `operation ${index + 1}`;
  if (typeof op !== "object" || op === null) return `${at} is not an object`;
  const { tag, old, new: next } = op as Record<string, unknown>;
  if (typeof tag !== "string" || !(TAGS as string[]).includes(tag)) {
    return `${at}: a tag is one of ${TAGS.join(", ")}`;
  }
  const needsOld = tag !== "new";
  const needsNew = tag === "elaborated" || tag === "new";
  const text = (value: unknown) => typeof value === "string" && value.trim() !== "";
  if (needsOld && !text(old)) return `${at}: a ${tag} operation needs its old text`;
  if (needsNew && !text(next)) return `${at}: a ${tag} operation needs its new text`;
  if (!needsOld && old !== undefined) return `${at}: a new operation has no old text`;
  if (!needsNew && next !== undefined) return `${at}: a ${tag} operation has no new text`;
  return undefined;
}

/**
 * Checks the operations against the real body. A quote that matches no free block becomes a removed
 * quote and, for a kept or elaborated operation, a new block. A block of the body that no operation
 * names is a refusal that lists the block.
 */
export function resolveOps(body: string, ops: unknown): Resolved {
  if (!Array.isArray(ops)) return { ok: false, reason: "the operations are a list" };
  for (const [index, op] of ops.entries()) {
    const rule = shapeRule(op, index);
    if (rule !== undefined) return { ok: false, reason: rule };
  }
  const free = splitBlocks(body);
  const resolved: ResolvedOp[] = [];
  for (const op of ops as Op[]) {
    if (op.tag === "new") {
      resolved.push({ tag: "new", new: op.new as string });
      continue;
    }
    const at = free.indexOf(op.old as string);
    if (at >= 0) {
      free.splice(at, 1);
      resolved.push({ ...op });
      continue;
    }
    resolved.push({ tag: "removed", old: op.old as string, unmatched: true });
    if (op.tag !== "removed") {
      resolved.push({ tag: "new", new: (op.tag === "kept" ? op.old : op.new) as string });
    }
  }
  if (free.length > 0) {
    return {
      ok: false,
      reason: `${free.length} block${free.length === 1 ? "" : "s"} of the current body ${
        free.length === 1 ? "is" : "are"
      } in no operation: give each a kept, elaborated or removed operation`,
      atRisk: free,
    };
  }
  return { ok: true, ops: resolved, body: bodyOf(resolved) };
}

/** A string diff: removed text in [- -] and added text in {+ +}. */
export function inlineDiff(old: string | undefined, next: string | undefined): string {
  if (old === next) return old ?? "";
  return [old === undefined ? "" : `[-${old}-]`, next === undefined ? "" : `{+${next}+}`]
    .filter((part) => part !== "")
    .join(" ");
}

/** The words two texts share at the head and the tail, and the changed middle of each. */
export function wordParts(
  old: string,
  next: string,
): { head: string; removed: string; added: string; tail: string } {
  const a = old.match(/\s+|\w+|[^\w\s]/g) ?? [];
  const b = next.match(/\s+|\w+|[^\w\s]/g) ?? [];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail++;
  }
  return {
    head: a.slice(0, head).join(""),
    removed: a.slice(head, a.length - tail).join(""),
    added: b.slice(head, b.length - tail).join(""),
    tail: a.slice(a.length - tail).join(""),
  };
}

/** A word diff: the words both texts share stay plain, and only the changed middle is marked. */
export function wordDiff(old: string, next: string): string {
  if (old === next) return old;
  const { head, removed, added, tail } = wordParts(old, next);
  return [
    head,
    removed === "" ? "" : `[-${removed}-]`,
    added === "" ? "" : `{+${added}+}`,
    tail,
  ].join("");
}

/** The block-by-block diff lines of the resolved operations. */
export function formatOps(ops: ResolvedOp[]): string[] {
  const lines: string[] = [];
  for (const op of ops) {
    if (lines.length > 0) lines.push("");
    if (op.tag === "kept") lines.push(op.old as string);
    else if (op.tag === "new") lines.push(inlineDiff(undefined, op.new));
    else if (op.tag === "removed") lines.push(inlineDiff(op.old, undefined));
    else lines.push(wordDiff(op.old as string, op.new as string));
  }
  return lines.join("\n").split("\n");
}
