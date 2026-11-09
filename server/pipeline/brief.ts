// The brief of one builder pass. See #build-implement and #build-stateless.
// Pure: it joins the ticket, the stories, the cited cards, the checks, the obligation, the ports and
// the last failure into one text, and cuts a failure to its end.
import type { BoardDecision } from "../board/fold";
import { parseTicket } from "../ticket/parse";
import { DECISION_PASS } from "./arbiter";
import { REPEAT_WARNING } from "./cap-counter";
import type { PortRange } from "./ports";

/** A failure keeps about this many characters, counted from its end. */
export const FAILURE_LIMIT = 4000;

export type BriefCard = {
  id: string;
  title: string;
  why: string;
  body: string;
  /** The options that were weighed and rejected, with the reason each lost. */
  rejected: { title: string; whyNot: string }[];
};

/** The id and title of a decided card, listed for every builder so it can search the map. */
export type DecidedCard = { id: string; title: string };

export type BriefInput = {
  /** The text of the ticket file. */
  ticketText: string;
  storyLines: string[];
  cards: BriefCard[];
  /** The make targets that decide the ticket. */
  checks: string[];
  obligation: string;
  /** The ticket's id, which a decision names. */
  ticketId: string;
  /** Every decided card of the map. */
  decidedCards: DecidedCard[];
  /** Every decision recorded so far in the run. */
  decisions: BoardDecision[];
  ports: PortRange;
  /** The last failure of the build, already cut; absent on the first pass. */
  failure?: string;
  /** True when the last counted failure repeated an earlier one. See #build-no-progress. */
  repeats?: boolean;
  /** True when the pass is a decision pass: the last failure is a spec gap, or findings repeat in one area. */
  decisionPass?: boolean;
};

/** The make targets in a ticket's Checks section. */
export function ticketChecks(ticketText: string): string[] {
  const lines = parseTicket("ticket", ticketText).sections.Checks ?? [];
  const targets: string[] = [];
  for (const line of lines) {
    const match = /^\s*[-*]\s+`?make ([A-Za-z0-9_.-]+)`?\s*$/.exec(line);
    if (match?.[1]) targets.push(match[1]);
  }
  return targets;
}

/** The failed step and the end of its output, cut to about 4,000 characters in all. */
export function failureText(step: string, output: string, limit = FAILURE_LIMIT): string {
  const head = `${step}\n`;
  const room = Math.max(0, limit - head.length);
  const tail = output.length > room ? output.slice(output.length - room) : output;
  return `${head}${tail}`;
}

function cardSection(card: BriefCard): string {
  const rejected = card.rejected.map((o) => `- Rejected: ${o.title} — ${o.whyNot}`);
  return [`### #${card.id} — ${card.title}`, `why: ${card.why}`, card.body, ...rejected]
    .filter((line) => line.trim() !== "")
    .join("\n");
}

function decisionLine(d: BoardDecision): string {
  return `- ${d.id}: ${d.rule} ${d.why}`;
}

/** The map, the earlier decisions and the rule that tells a builder what to search and what to record. */
function decisionSections(input: BriefInput): string[] {
  const cards = input.decidedCards.map((card) => `- #${card.id} — ${card.title}`);
  return [
    `## The map\n\nBefore you decide a question that no cited card answers, search the map for its terms with \`werk search "<term>"\`, and read every match with \`werk show <card-id>\`. A decided card that answers the question binds you like a cited card. Here is every decided card, by id and title:\n\n${cards.length > 0 ? cards.join("\n") : "None."}`,
    `## Decisions made during this run\n\nNo decided card gave these, so an agent of this run chose each one. Hold to each as if it were a decided card.\n\n${input.decisions.length > 0 ? input.decisions.map(decisionLine).join("\n") : "None."}`,
    "## What a decision is\n\nA decision is a choice of behaviour that a person or another agent sees, a limit on what the product may do, or a structure that later tickets follow. A name, a path, a port, a message format, a setting or the inside of one module is not a decision: pick it and let the code hold it.",
  ];
}

const RULES = [
  "Do not weaken, skip, or delete a test to make a check pass.",
  "Ask no question. No person is here.",
  "Record a decision for each choice that no card gives, at the moment you make it.",
];

/** How a builder names the cause of the last failure. See #build-dispute and #build-missing-decision. */
function causeSection(ticketId: string): string {
  return `## Name the cause\n\nWhen you hold a finding of the grader to be false, say so before you finish: \`werk cause ${ticketId} --cause "false finding" --line <line id> --reason "<why the finding is false>"\`. If the grader fails the same line again, an arbiter reads your reason and rules; a waived line fails the ticket no more, and an upheld finding stays. When the last failure comes from a question that no card answers, name \`--cause "spec gap"\` and record a decision.`;
}

/** The brief: it starts with the implement skill and holds everything a fresh pass needs. */
export function buildBrief(input: BriefInput): string {
  const parts = [
    "/implement the ticket below.",
    `## Ticket\n\n${input.ticketText.trim()}`,
    `## Stories it delivers\n\n${input.storyLines.length > 0 ? input.storyLines.join("\n") : "None."}`,
    `## Decided cards it cites\n\n${input.cards.length > 0 ? input.cards.map(cardSection).join("\n\n") : "None."}`,
    `## Checks\n\n${input.checks.length > 0 ? input.checks.map((c) => `- \`make ${c}\``).join("\n") : "None."}`,
    ...decisionSections(input),
    `## Card obligation\n\nThis build has a card obligation, \`${input.obligation}\`. Close it before you finish, in one of two ways.\n\nRecord a decision for each choice that no card gives: \`werk decide ${input.ticketId} --question "..." --option "<label> — <why>" --chosen "<label>" --rule "..." --why "..." --review "..." --card <card-id> [--card <card-id> --basis "<card-id> — <what it takes>"]\`.\n\nOr, when every choice came from cards, record them: \`werk followed ${input.obligation} --cards <card-id>,<card-id>\`.`,
    `## Ports\n\nEvery server you or a test start takes its port from the range ${input.ports.first} to ${input.ports.last}. Never fix one port in code or in a test.`,
    `## Rules\n\n${RULES.map((rule) => `- ${rule}`).join("\n")}`,
    `## Last failure\n\n${input.failure === undefined ? "Nothing is done yet. This is the first pass." : input.failure}`,
    ...(input.repeats ? [`## Repeat\n\n${REPEAT_WARNING}`] : []),
    ...(input.decisionPass ? [`## Decision pass\n\n${DECISION_PASS}`] : []),
    ...(input.failure === undefined ? [] : [causeSection(input.ticketId)]),
  ];
  return `${parts.join("\n\n")}\n`;
}
