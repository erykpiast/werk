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

export type RedFollowUpInput = {
  /** The title of the merged ticket. */
  sourceTitle: string;
  /** The cards the merged ticket cites; the follow-up cites them too. */
  cites: string[];
  /** The merged ticket's touches line. */
  touches: string;
  /** Each check that was red at the merge, with its output. */
  reds: { check: string; output: string }[];
};

/** The tail of one check's output kept in the follow-up, so a ticket stays within its size limit. */
const TAIL_LIMIT = 800;

/** The last lines of an output, indented so none can read as a section heading, with its paths cut. */
function tailOf(output: string): string[] {
  const text = output.trim();
  const tail = text.length > TAIL_LIMIT ? text.slice(text.length - TAIL_LIMIT) : text;
  return tail.split("\n").map((line) => `    ${cutPaths(line)}`.trimEnd());
}

/** The text of the follow-up ticket for the red checks of one merge. It waits on nothing. */
export function redFollowUpText(input: RedFollowUpInput): string {
  const checks = input.reds.map((r) => r.check);
  const named = input.reds.flatMap((r) => [
    `- make ${r.check} was red on the merged tree. The tail of its output:`,
    "",
    ...tailOf(r.output),
    "",
  ]);
  return [
    `title: ${cutPaths(`Fix the red checks at the merge of ${input.sourceTitle}`)}`,
    `cites: ${input.cites.join(", ")}`,
    "blocked_by:",
    "stories:",
    `touches: ${input.touches}`,
    "",
    "## What to build",
    "",
    "The merge of the source ticket moved the main line while these checks were red on the merged tree. Decide for each whether the check or the code is wrong, and make it green.",
    "",
    ...named,
    "## Acceptance criteria",
    "",
    ...checks.map((check) => `- [ ] make ${check} is green on the main line.`),
    "",
    "## Checks",
    "",
    ...checks.map((check) => `- \`make ${check}\``),
    "",
  ].join("\n");
}
