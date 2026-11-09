// The review of a green pass: the prompt of the reviewer, its reply read into findings, and the rule
// that says which findings block. See #pipe-review, #pipe-review-areas, #pipe-review-severity and
// #pipe-review-limit.
// Pure: it builds the prompt text and reads the reply text. The reviewer session is in reviewer.ts.
import type { BoardFinding } from "../board/fold";
import { failureText } from "./brief";
import { DIFF_LIMIT } from "./grade";

export type Finding = BoardFinding;

/** The areas a review reads for, in the order the prompt names them. */
export const AREAS = [
  "design",
  "maintainability",
  "tests",
  "security and dependencies",
  "performance",
] as const;

/** The severities that fail a pass. Every other severity, or none, is recorded and blocks nothing. */
export const BLOCKING = ["CRITICAL", "HIGH"] as const;

/** A build runs at most this many reviews. */
export const REVIEW_LIMIT = 2;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** The text between the first opening brace and the last closing brace, or the whole reply. */
function jsonText(reply: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(reply);
  const body = fenced?.[1] ?? reply;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  return start >= 0 && end > start ? body.slice(start, end + 1) : body;
}

/**
 * Reads a reviewer's reply into findings. A reply that is not a JSON object with a list of findings
 * holds none. A severity is kept as the reviewer wrote it, so an unknown one stays visible on the pass.
 */
export function parseReview(reply: string | undefined): Finding[] {
  if (reply === undefined) return [];
  let data: unknown;
  try {
    data = JSON.parse(jsonText(reply));
  } catch {
    return [];
  }
  const raw = (data as { findings?: unknown } | null)?.findings;
  if (!Array.isArray(raw)) return [];
  const findings: Finding[] = [];
  for (const item of raw) {
    const f = (item ?? {}) as Record<string, unknown>;
    const impact = text(f.impact);
    if (impact === "") continue;
    const line = Number.isInteger(f.line) ? (f.line as number) : undefined;
    findings.push({
      area: text(f.area),
      severity: text(f.severity),
      file: text(f.file),
      ...(line === undefined ? {} : { line }),
      impact,
      fix: text(f.fix),
    });
  }
  return findings;
}

/** True when the finding's severity is CRITICAL or HIGH. */
export const blocks = (finding: Finding): boolean =>
  (BLOCKING as readonly string[]).includes(finding.severity);

export const blockingFindings = (findings: Finding[]): Finding[] => findings.filter(blocks);

/** The text of a blocking review for the next brief: each blocking finding with its fix. */
export function reviewFailureText(findings: Finding[]): string {
  const lines = blockingFindings(findings).map(
    (f) =>
      `- ${f.severity} ${f.area} at ${f.file}${f.line === undefined ? "" : `:${f.line}`}: ${f.impact} Fix: ${f.fix}`,
  );
  return failureText("the reviewer found these problems; fix each one", lines.join("\n"));
}

export type ReviewInput = { diff: string; ticketText: string };

/** The prompt of the reviewer session. */
export function reviewPrompt(input: ReviewInput): string {
  const diff =
    input.diff.length > DIFF_LIMIT
      ? `${input.diff.slice(0, DIFF_LIMIT)}\n... the diff is cut here; read the rest with git diff.`
      : input.diff;
  const parts = [
    "You are the reviewer. You read a diff once, for the quality of its code, and you change nothing. Your tools only read.",
    `Judge how the change is written, not whether it meets its ticket. Read it for these areas: ${AREAS.join(", ")}.`,
    "Give each problem as one finding with its area, a severity, the file and line, the impact and a fix. The severity is CRITICAL, HIGH, MEDIUM or LOW. Use CRITICAL or HIGH only for a defect that a later change would pay for. Report nothing when the diff is sound.",
    `## Diff against the merged tip\n\n\`\`\`diff\n${diff}\n\`\`\``,
    `## Ticket\n\n${input.ticketText.trim()}`,
    `## Reply\n\nReply with one JSON object and nothing else:\n\n{"findings":[{"area":"<one of the areas>","severity":"<CRITICAL|HIGH|MEDIUM|LOW>","file":"<path>","line":<number>,"impact":"<what goes wrong>","fix":"<what to change>"}]}\n\nReply {"findings":[]} when there is none.`,
  ];
  return `${parts.join("\n\n")}\n`;
}
