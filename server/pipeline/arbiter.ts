// The arbiter's side of the build: the prompts of its two causes, its answers read into a decision or
// a ruling, and the rules that start a decision pass. See #build-arbiter, #build-dispute and
// #build-missing-decision. Pure: the arbiter session is in arbiter-run.ts.
import type { BoardCause, BoardDecision, GapDecision } from "../board/fold";
import type { BriefCard } from "./brief";
import type { GradedLine } from "./grade";

/** Why an arbiter starts: a gap that needs a decision, or a finding the builder disputed twice. */
export type ArbiterCause = "gap" | "dispute";

const cardText = (card: BriefCard): string =>
  [`### #${card.id} — ${card.title}`, `why: ${card.why}`, card.body]
    .filter((line) => line.trim() !== "")
    .join("\n");

const decisionsText = (decisions: BoardDecision[]): string =>
  decisions.length > 0 ? decisions.map((d) => `- ${d.id}: ${d.rule} ${d.why}`).join("\n") : "None.";

type Context = {
  ticketText: string;
  closure: BriefCard[];
  decisions: BoardDecision[];
};

const contextParts = (input: Context): string[] => [
  `## Ticket\n\n${input.ticketText.trim()}`,
  `## Decided cards the ticket rests on\n\n${input.closure.length > 0 ? input.closure.map(cardText).join("\n\n") : "None."}`,
  `## Decisions made during this run\n\nHold to each as if it were a decided card.\n\n${decisionsText(input.decisions)}`,
];

/** The prompt that asks the arbiter to answer one gap. */
export function gapPrompt(input: Context & { gap: GapDecision; line: GradedLine }): string {
  const options = input.gap.options.map(
    (o, i) =>
      `${i + 1}. ${o.label}${o.recommended ? " (recommended)" : ""}${o.why ? ` — ${o.why}` : ""}`,
  );
  return `${[
    "You are the arbiter. A grader found a gap that needs a decision, and no person is here to answer it. You read the question, the ticket, the cards and the run's decisions, and you change nothing. Your tools only read.",
    "Pick the option that a careful engineer would recommend. An option marked recommended wins unless a decided card forbids it. Without a recommendation, prefer the answer that is safest when wrong and easiest to undo: deny by default, least privilege, the smallest interface, no data deleted; on a tie, the answer that changes the fewest decided cards.",
    "Answer blocked only when no option can be ranked: a secret, an account or a resource that does not exist, or every option breaks a decided card.",
    ...contextParts(input),
    `## The gap\n\nLine ${input.line.id} "${input.line.label}": ${input.line.gap}`,
    `## The question\n\n${input.gap.question}\n\n${options.join("\n")}`,
    `## Reply\n\nReply with one JSON object and nothing else.\n\nTo pick an option: {"verdict":"decided","chosen":"<the label of the option, exactly>","rule":"<the chosen answer as one rule>","why":"<why it wins>","review":"<the condition under which a person should review it>","refines":"<id of the decided card the rule refines>","basis":[{"card":"<another card id>","why":"<what the choice takes from it>"}]}\n\nWhen no option can be ranked: {"verdict":"blocked","reason":"<why no option can be ranked>"}`,
  ].join("\n\n")}\n`;
}

/** The prompt that asks the arbiter to rule on one finding the builder disputed. */
export function disputePrompt(
  input: Context & { line: GradedLine; cause: BoardCause; diff: string },
): string {
  return `${[
    "You are the arbiter. A grader failed a line twice, and the builder says the finding is false. You read the finding, the builder's reason, the cards and the diff, and you rule once. You change nothing. Your tools only read.",
    "Waive the finding when the builder is right: the diff meets the criterion, or the card does not forbid what the diff does. Uphold it when the grader is right. A waived line fails the ticket no more.",
    ...contextParts(input),
    `## Diff\n\n\`\`\`diff\n${input.diff}\n\`\`\``,
    `## The finding\n\nLine ${input.line.id} "${input.line.label}" scored ${input.line.score}: ${input.line.gap}`,
    `## The builder's reason\n\n${input.cause.reason}`,
    `## Reply\n\nReply with one JSON object and nothing else: {"ruling":"waive" or "uphold","reason":"<why>"}`,
  ].join("\n\n")}\n`;
}

export type GapAnswer =
  | {
      kind: "decided";
      chosen: number;
      rule: string;
      why: string;
      review: string;
      refines: string;
      basis: { card: string; why: string }[];
    }
  | { kind: "blocked"; reason: string };

export type DisputeAnswer = { ruling: "waive" | "uphold"; reason: string };

function readJson(reply: string | undefined): Record<string, unknown> | undefined {
  if (reply === undefined) return undefined;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(reply);
  const text = fenced?.[1] ?? reply;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    const data = JSON.parse(text.slice(start, end + 1));
    return typeof data === "object" && data !== null
      ? (data as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

const word = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Reads the arbiter's answer to a gap. Undefined when it is no answer: the pick is not an option. */
export function parseGapAnswer(
  reply: string | undefined,
  gap: GapDecision,
  cards: string[],
): GapAnswer | undefined {
  const data = readJson(reply);
  if (!data) return undefined;
  if (data.verdict === "blocked") {
    const reason = word(data.reason);
    return reason === "" ? undefined : { kind: "blocked", reason };
  }
  if (data.verdict !== "decided") return undefined;
  const label = word(data.chosen).toLowerCase();
  const chosen = gap.options.findIndex((o) => o.label.toLowerCase() === label);
  const [rule, why, review] = [word(data.rule), word(data.why), word(data.review)];
  if (chosen === -1 || rule === "" || why === "" || review === "") return undefined;
  const refines = cards.includes(word(data.refines)) ? word(data.refines) : (cards[0] ?? "");
  const basis = (Array.isArray(data.basis) ? data.basis : []).flatMap((line) => {
    const { card, why: takes } = (line ?? {}) as Record<string, unknown>;
    return cards.includes(word(card)) && word(card) !== refines && word(takes) !== ""
      ? [{ card: word(card), why: word(takes) }]
      : [];
  });
  return { kind: "decided", chosen, rule, why, review, refines, basis };
}

/** The answer when the arbiter cannot answer twice: the first option the grader named stands. */
export function firstOptionStands(gap: GapDecision, cards: string[]): GapAnswer {
  return {
    kind: "decided",
    chosen: 0,
    rule: `${(gap.options[0] as GapDecision["options"][number]).label}.`,
    why: "The arbiter gave no readable answer twice, so the first option named stands.",
    review: "The arbiter did not rank the options; a person should check this answer.",
    refines: cards[0] ?? "",
    basis: [],
  };
}

/** Reads the arbiter's ruling on a dispute. Undefined when it is no ruling. */
export function parseDisputeAnswer(reply: string | undefined): DisputeAnswer | undefined {
  const data = readJson(reply);
  if (!data || (data.ruling !== "waive" && data.ruling !== "uphold")) return undefined;
  const reason = word(data.reason);
  return reason === "" ? undefined : { ruling: data.ruling, reason };
}

/**
 * The lines of a dispute: lines that the builder disputed in this pass, that failed again at this grade,
 * and that failed at the grade before. A line with a ruling is not disputed again.
 */
export function disputedLines(input: {
  named: BoardCause[];
  failedNow: GradedLine[];
  failedBefore: string[];
  ruled: string[];
}): { line: GradedLine; cause: BoardCause }[] {
  const out: { line: GradedLine; cause: BoardCause }[] = [];
  for (const cause of input.named.filter((c) => c.cause === "false finding")) {
    for (const line of input.failedNow) {
      const named = cause.lines.length === 0 || cause.lines.includes(line.id);
      if (!named || line.regression) continue;
      if (!input.failedBefore.includes(line.id) || input.ruled.includes(line.id)) continue;
      if (!out.some((o) => o.line.id === line.id)) out.push({ line, cause });
    }
  }
  return out;
}

/** The area of one id of a fingerprint: a grade line, or the area of a review finding. */
function areaOf(id: string): string | undefined {
  if (id.startsWith("grade:")) return id.slice("grade:".length);
  if (id.startsWith("review:")) return id.slice("review:".length).split(":")[0];
  return undefined;
}

/** True when the last two passes of the build both failed in one area. See #build-missing-decision. */
export function sameAreaTwice(passes: { red?: string[]; result: string }[]): boolean {
  const [before, last] = passes.slice(-2);
  if (!before || !last || before.result !== "red" || last.result !== "red") return false;
  const areas = (ids: string[] | undefined) =>
    new Set((ids ?? []).flatMap((id) => areaOf(id) ?? []));
  const earlier = areas(before.red);
  return [...areas(last.red)].some((area) => earlier.has(area));
}

/** The text a decision pass adds to its brief. */
export const DECISION_PASS =
  "This is a decision pass. The last failure shows a question that no card answers. State the question, list the answers you see, and record the one a careful engineer would recommend as a decision of the run. Prefer the answer that is safest when wrong and easiest to undo: deny by default, least privilege, the smallest interface, no data deleted; on a tie, the answer that changes the fewest decided cards. Then build on it.";
