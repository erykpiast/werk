// The grade of one pass: the lines a grader judges, its reply read into verdicts, and the rule that
// turns a verdict into a pass or a fail. See #pipe-grader, #pipe-grader-converge, #build-judge-reask,
// #build-judge-scope-text and #build-findings-ledger.
// Pure: it builds the prompt text and reads the reply text. The grader session is in grader.ts.
import type {
  BoardDecision,
  BoardGrade,
  BoardGradeLine,
  BoardRuling,
  BoardState,
  GapDecision,
} from "../board/fold";
import type { MapState, Obligation } from "../map/fold";
import { parseTicket } from "../ticket/parse";
import { type BriefCard, failureText } from "./brief";

export type Grade = BoardGrade;
export type GradedLine = BoardGradeLine;

export type LineKind = "delivery" | "contradiction" | "scope";

/** One thing the grader must give a verdict on. */
export type GradeLine = { id: string; kind: LineKind; label: string };

/** A line as the grader's reply gives it. */
export type Verdict = {
  id: string;
  score: number;
  gap: string;
  regression: boolean;
  decision?: GapDecision;
};

/** The gap's question and options, read from a verdict's `decision`; undefined when it holds none. */
export function readGapDecision(value: unknown): GapDecision | undefined {
  const { question, options } = (value ?? {}) as { question?: unknown; options?: unknown };
  if (typeof question !== "string" || question.trim() === "" || !Array.isArray(options)) {
    return undefined;
  }
  const read: GapDecision["options"] = [];
  for (const item of options) {
    const { label, why, recommended } = (item ?? {}) as Record<string, unknown>;
    if (typeof label !== "string" || label.trim() === "") continue;
    read.push({
      label: label.trim(),
      ...(typeof why === "string" && why.trim() !== "" ? { why: why.trim() } : {}),
      ...(recommended === true ? { recommended: true } : {}),
    });
  }
  return read.length === 0 ? undefined : { question: question.trim(), options: read };
}

/** A score of this or more passes. */
export const PASS_SCORE = 3;

/** The id of the scope line. */
export const SCOPE_LINE = "scope";

/** The diff in the prompt is cut at this length; the grader reads the rest with git. */
export const DIFF_LIMIT = 100_000;

/** The acceptance criteria of a ticket, one text each, in order. */
export function criteriaOf(ticketText: string): string[] {
  const lines = parseTicket("ticket", ticketText).sections["Acceptance criteria"] ?? [];
  const criteria: string[] = [];
  for (const line of lines) {
    const match = /^\s*[-*]\s+(?:\[[ xX]\]\s*)?(.+?)\s*$/.exec(line);
    if (match?.[1]) criteria.push(match[1]);
  }
  return criteria;
}

/** The What to build section of a ticket, as text. */
export function whatToBuild(ticketText: string): string {
  return (parseTicket("ticket", ticketText).sections["What to build"] ?? []).join("\n").trim();
}

/**
 * The decided cards of a ticket's dependency closure: the cited cards, every decided card they
 * depend on, and every decided parent above them, followed to the end. The order is the order met.
 */
export function closureCards(map: MapState, cited: string[]): BriefCard[] {
  const seen = new Set<string>();
  const order: string[] = [];
  const queue = [...cited];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    if (seen.has(id)) continue;
    seen.add(id);
    const node = map.nodes.get(id);
    if (node?.kind !== "card" || node.ghost || node.status !== "decided") continue;
    order.push(id);
    if (node.parent !== undefined) queue.push(node.parent);
    for (const link of map.links) {
      if (link.type === "depends_on" && link.from === id) queue.push(link.to);
    }
  }
  return order.flatMap((id) => {
    const node = map.nodes.get(id);
    if (!node) return [];
    const rejected = map.links
      .filter((link) => link.type === "alternative_to" && link.to === id)
      .flatMap((link) => {
        const option = map.nodes.get(link.from);
        return option?.kind === "option"
          ? [{ title: option.title, whyNot: option.whyNot ?? "" }]
          : [];
      });
    return [{ id, title: node.title, why: node.why, body: node.body, rejected }];
  });
}

/** The lines of a grade: a delivery line per criterion, a contradiction line per card, one scope line. */
export function gradeLines(
  criteria: string[],
  closure: { id: string; title: string }[],
): GradeLine[] {
  return [
    ...criteria.map(
      (label, index): GradeLine => ({ id: `c${index + 1}`, kind: "delivery", label }),
    ),
    ...closure.map(
      (card): GradeLine => ({ id: `card:${card.id}`, kind: "contradiction", label: card.title }),
    ),
    { id: SCOPE_LINE, kind: "scope", label: "the diff builds nothing that the ticket leaves out" },
  ];
}

/** The text between the first opening brace and the last closing brace, or the whole reply. */
function jsonText(reply: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(reply);
  const text = fenced?.[1] ?? reply;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
}

export type ParsedReply = { verdicts: Verdict[]; advice: string[] };

/** Reads a grader's reply. Undefined when it is not a JSON object with a list of verdicts. */
export function parseReply(reply: string | undefined, wanted: string[]): ParsedReply | undefined {
  if (reply === undefined) return undefined;
  let data: unknown;
  try {
    data = JSON.parse(jsonText(reply));
  } catch {
    return undefined;
  }
  const raw = (data as { verdicts?: unknown } | null)?.verdicts;
  if (!Array.isArray(raw)) return undefined;
  const verdicts: Verdict[] = [];
  for (const item of raw) {
    const { line, score, gap, regression, decision } = (item ?? {}) as Record<string, unknown>;
    if (typeof line !== "string" || !wanted.includes(line)) continue;
    if (verdicts.some((v) => v.id === line)) continue;
    if (!Number.isInteger(score) || (score as number) < 1 || (score as number) > 5) continue;
    const needed = readGapDecision(decision);
    verdicts.push({
      id: line,
      score: score as number,
      gap: typeof gap === "string" ? gap.trim() : "",
      regression: regression === true,
      ...(needed ? { decision: needed } : {}),
    });
  }
  const adviceRaw = (data as { advice?: unknown }).advice;
  const advice = Array.isArray(adviceRaw)
    ? adviceRaw.filter((a): a is string => typeof a === "string" && a.trim() !== "")
    : [];
  return { verdicts, advice };
}

/** The ids in `lines` that have no verdict. */
export function missingIds(lines: GradeLine[], verdicts: { id: string }[]): string[] {
  return lines.filter((line) => !verdicts.some((v) => v.id === line.id)).map((line) => line.id);
}

/**
 * Turns verdicts into graded lines. A score of 3 or more passes. A line that passed at the earlier
 * grade fails only when the grader flags a regression; a line that failed before fails again while
 * its gap is open, which the grader shows by a low score.
 */
export function settle(
  lines: GradeLine[],
  verdicts: Verdict[],
  earlier: GradedLine[],
): GradedLine[] {
  const settled: GradedLine[] = [];
  for (const line of lines) {
    const verdict = verdicts.find((v) => v.id === line.id);
    if (!verdict) continue;
    const before = earlier.find((e) => e.id === line.id);
    const pass = verdict.score >= PASS_SCORE || (before?.pass === true && !verdict.regression);
    settled.push({
      id: line.id,
      label: line.label,
      score: verdict.score,
      gap: verdict.gap === "" && !pass ? "the grader named no gap" : verdict.gap,
      pass,
      ...(verdict.regression ? { regression: true } : {}),
      ...(verdict.decision && !pass ? { decision: verdict.decision } : {}),
    });
  }
  return settled;
}

/** The grade's lines laid over the earlier ones, so a line left out keeps its last verdict. */
export function carry(earlier: GradedLine[], grade: Grade): GradedLine[] {
  const carried = earlier.filter((e) => !grade.lines.some((l) => l.id === e.id));
  return [...carried, ...grade.lines];
}

export const failedLines = (grade: Grade): GradedLine[] => grade.lines.filter((l) => !l.pass);

/** The last grade of a ticket: the latest grade of its latest build that has one. */
export function lastGradeOf(board: BoardState, ticketId: string): GradedLine[] {
  const builds = Object.values(board.builds ?? {}).filter((b) => b.ticket === ticketId);
  for (const build of builds.reverse()) if (build.grade) return build.grade.lines;
  return [];
}

/** The latest ruling on a line of a ticket, or undefined when the arbiter judged none. */
export function rulingOf(
  rulings: BoardRuling[],
  ticket: string,
  line: string,
): BoardRuling | undefined {
  return rulings.filter((r) => r.ticket === ticket && r.line === line).at(-1);
}

/**
 * Lays the arbiter's waivers over a grade: a failed line with a waive ruling passes, unless the grader
 * marks it a regression. The ruling binds this build and every later one. See #build-dispute.
 */
export function applyRulings(grade: Grade, rulings: BoardRuling[], ticket: string): Grade {
  return {
    ...grade,
    lines: grade.lines.map((line) => {
      if (line.pass || line.regression) return line;
      const ruling = rulingOf(rulings, ticket, line.id);
      if (ruling?.ruling !== "waive") return line;
      return { ...line, pass: true, gap: `waived by the arbiter: ${ruling.reason}` };
    }),
  };
}

/** The text of a failed grade for the next brief: each failed line with its gap and any upheld ruling. */
export function gradeFailureText(grade: Grade, upheld: BoardRuling[] = []): string {
  const lines = failedLines(grade).map((l) => {
    const ruling = upheld.filter((r) => r.line === l.id && r.ruling === "uphold").at(-1);
    const note = ruling ? ` The arbiter upheld this finding: ${ruling.reason}. Fix it.` : "";
    return `- ${l.id} "${l.label}" scored ${l.score}${l.regression ? " (regression)" : ""}: ${l.gap}${note}`;
  });
  return failureText("the grader failed these lines; fix each gap", lines.join("\n"));
}

/** The record of a card obligation as the grader reads it. */
export function obligationRecord(
  obligation: Obligation | undefined,
  decisions: BoardDecision[],
  build: string,
): string {
  if (!obligation?.closed) return "Open: the pass recorded neither a decision nor a followed card.";
  if (obligation.closed.how === "followed") {
    return `No new decision. The pass named these cards: ${obligation.closed.cards.map((c) => `#${c}`).join(", ")}.`;
  }
  const own = decisions.filter((d) => d.build === build);
  return `Decided. ${own.length > 0 ? own.map((d) => `- ${d.id}: ${d.rule}`).join("\n") : "No decision text."}`;
}

export type PromptInput = {
  diff: string;
  ticketText: string;
  storyLines: string[];
  criteria: string[];
  closure: BriefCard[];
  decisions: BoardDecision[];
  obligation: string;
  /** True when the obligation says "no new decision": the grader then names unrecorded choices. */
  wantsAdvice: boolean;
  /** The lines that this answer must cover. */
  lines: GradeLine[];
  /** The arbiter's rulings on this ticket's lines; a waived line must not be failed again. */
  rulings?: BoardRuling[];
  /** The grade before this one, as each line stood. Empty at the first grade of a ticket. */
  earlier: GradedLine[];
};

function cardText(card: BriefCard): string {
  const rejected = card.rejected.map((o) => `- Rejected: ${o.title} — ${o.whyNot}`);
  return [`### #${card.id} — ${card.title}`, `why: ${card.why}`, card.body, ...rejected]
    .filter((line) => line.trim() !== "")
    .join("\n");
}

function earlierText(earlier: GradedLine[]): string {
  if (earlier.length === 0) {
    return "This is the first grade. Name every gap you find on every line, in this one answer.";
  }
  const failed = earlier
    .filter((l) => !l.pass)
    .map((l) => `- ${l.id} failed (${l.score}): ${l.gap}`);
  const passed = earlier.filter((l) => l.pass).map((l) => `- ${l.id} passed (${l.score})`);
  return [
    "This is a later grade. Do not read the diff fresh.",
    "A line that failed before fails again only while its gap is still open. Give it a score of 3 or more when the gap is closed.",
    'A line that passed before fails only for a regression: something that worked at the earlier grade and that the changes since then broke. Flag it with "regression": true and a score below 3. A gap that was there before and was not named then does not fail a line.',
    "",
    "Failed at the earlier grade:",
    failed.length > 0 ? failed.join("\n") : "None.",
    "",
    "Passed at the earlier grade:",
    passed.length > 0 ? passed.join("\n") : "None.",
  ].join("\n");
}

function rulingsText(rulings: BoardRuling[]): string {
  return [
    "The arbiter ruled on these lines. A waived line passes unless you mark it a regression. An upheld finding stays open.",
    ...rulings.map((r) => `- ${r.line} ${r.ruling === "waive" ? "waived" : "upheld"}: ${r.reason}`),
  ].join("\n");
}

/** The prompt of one grader session. */
export function gradePrompt(input: PromptInput): string {
  const diff =
    input.diff.length > DIFF_LIMIT
      ? `${input.diff.slice(0, DIFF_LIMIT)}\n... the diff is cut here; read the rest with git diff.`
      : input.diff;
  const lines = input.lines.map((l) => `- ${l.id} (${l.kind}): ${l.label}`);
  const parts = [
    "You are the grader. You read a diff against its ticket and the decided cards, and you change nothing. Your tools only read.",
    "Give one verdict for each line listed under Lines. A verdict has a score from 1 to 5, where 3 or more passes, and a gap. The gap names the unmet criterion, the contradiction or the out-of-scope behaviour, with the file, line or test that shows it. A score below 3 with no gap is useless.",
    [
      "- A delivery line asks: does the diff meet this acceptance criterion?",
      "- A contradiction line asks: does the diff do something this card forbids, or do it differently? A part of a card that the diff does not build yet passes. Never ask for a missing part of a card.",
      "- The scope line asks: does the diff build a behaviour that the acceptance criteria, the stories and What to build all leave out? Fail only such a behaviour, and name each one in the gap. A behaviour that What to build asks for in prose is in scope.",
    ].join("\n"),
    `## Diff against the merged tip\n\n\`\`\`diff\n${diff}\n\`\`\``,
    `## Ticket\n\n${input.ticketText.trim()}`,
    `## What to build\n\n${whatToBuild(input.ticketText) || "None."}`,
    `## Acceptance criteria\n\n${input.criteria.length > 0 ? input.criteria.map((c, i) => `c${i + 1}. ${c}`).join("\n") : "None."}`,
    `## Stories\n\n${input.storyLines.length > 0 ? input.storyLines.join("\n") : "None."}`,
    `## Decided cards of the ticket's closure\n\n${input.closure.length > 0 ? input.closure.map(cardText).join("\n\n") : "None."}`,
    `## Decisions made during this run\n\nHold to each as if it were a decided card.\n\n${input.decisions.length > 0 ? input.decisions.map((d) => `- ${d.id}: ${d.rule} ${d.why}`).join("\n") : "None."}`,
    `## Obligation record\n\n${input.obligation}${input.wantsAdvice ? "\n\nThe record says no new decision. Name each choice in the diff that no named card gives, in the advice list. Advice fails nothing." : ""}`,
    `## Earlier grade\n\n${earlierText(input.earlier)}`,
    ...(input.rulings && input.rulings.length > 0
      ? [`## Rulings of the arbiter\n\n${rulingsText(input.rulings)}`]
      : []),
    `## Lines\n\n${lines.join("\n")}`,
    `## Reply\n\nReply with one JSON object and nothing else:\n\n{"verdicts":[{"line":"<line id>","score":<1 to 5>,"gap":"<the gap, empty when the line passes>","regression":<true or false>,"decision":<optional>}],"advice":["<an unrecorded choice>"]}\n\nGive one verdict for every line under Lines.\n\nWhen a gap exists because no card, no decision and no criterion says what the product should do, and the builder cannot settle it from the code, add "decision":{"question":"<the question>","options":[{"label":"<answer>","why":"<what it gives>","recommended":<true on the answer you recommend>}]} to that verdict. List at least two answers. Add it for no other gap.`,
  ];
  return `${parts.join("\n\n")}\n`;
}
