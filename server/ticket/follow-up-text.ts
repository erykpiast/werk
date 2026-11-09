// The text of a follow-up ticket that quotes the small grader gaps of a source ticket.
// See #build-grade-defer and #plan-ticket-shape. Pure: it reads the source ticket's text and returns text.
import { findPath } from "./own-checks";
import { listOf, parseTicket } from "./parse";

export type QuotedGap = { card: string; score: number; gap: string };

/** A run of characters that can make up a path; the own ticket check decides whether it is one. */
const CANDIDATE = /[\w.@~/-]*\/[\w.@~/-]*|[\w.@-]+\.[A-Za-z0-9]+/g;

const FILE_NAME = /^[\w.@-]+\.[A-Za-z0-9]+$/;

/**
 * Cuts every file path in the text to its bare file name. A bare file name is set in bold, so the
 * ticket's own check, which reads a plain file name as a path, still reads it as a name.
 */
export function cutPaths(text: string): string {
  return text.replace(CANDIDATE, (candidate) => {
    const tail = /[.:]+$/.exec(candidate)?.[0] ?? "";
    const path = tail === "" ? candidate : candidate.slice(0, -tail.length);
    if (findPath(path) === undefined) return candidate;
    const name = path.replace(/\/+$/, "").split("/").pop() ?? "";
    if (name === "") return tail;
    return `${FILE_NAME.test(name) ? `**${name}**` : name}${tail}`;
  });
}

/** One gap as one line, with its paths cut. */
const quote = (gap: string): string => cutPaths(gap.replace(/\s+/g, " ").trim());

export type FollowUpInput = {
  /** The title of the source ticket. */
  sourceTitle: string;
  /** The number of the source ticket in its subtree. */
  sourceNumber: number;
  /** The source ticket's text; its touches and checks carry over. */
  sourceText: string;
  gaps: QuotedGap[];
};

/** The text of the follow-up ticket. It cites the gaps' cards and waits on the source ticket. */
export function followUpText(input: FollowUpInput): string {
  const source = parseTicket("source", input.sourceText);
  const cites = [...new Set(input.gaps.map((g) => g.card))];
  const checks = (source.sections.Checks ?? []).filter((l) => l.trim() !== "");
  const quoted = input.gaps.map((g) => `- #${g.card} scored ${g.score}: ${quote(g.gap)}`);
  const criteria = cites.map((card) => `- [ ] The gap quoted for #${card} is closed.`);
  return [
    `title: ${cutPaths(`Close the small grader gaps left in ${input.sourceTitle}`)}`,
    `cites: ${cites.join(", ")}`,
    `blocked_by: ${input.sourceNumber}`,
    "stories:",
    `touches: ${listOf(source.header.touches).join(", ")}`,
    "",
    "## What to build",
    "",
    "Close each gap that the grader found on the last pass of the source ticket. Each gap is quoted as the grader wrote it.",
    "",
    ...quoted,
    "",
    "## Acceptance criteria",
    "",
    ...criteria,
    "",
    "## Checks",
    "",
    ...checks,
    "",
  ].join("\n");
}
