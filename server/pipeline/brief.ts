// The brief of one builder pass. See #build-implement and #build-stateless.
// Pure: it joins the ticket, the stories, the cited cards, the checks, the obligation, the ports and
// the last failure into one text, and cuts a failure to its end.
import { parseTicket } from "../ticket/parse";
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

export type BriefInput = {
  /** The text of the ticket file. */
  ticketText: string;
  storyLines: string[];
  cards: BriefCard[];
  /** The make targets that decide the ticket. */
  checks: string[];
  obligation: string;
  ports: PortRange;
  /** The last failure of the build, already cut; absent on the first pass. */
  failure?: string;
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

const RULES = [
  "Do not weaken, skip, or delete a test to make a check pass.",
  "Ask no question. No person is here.",
  "Record a decision for each choice that no card gives, at the moment you make it.",
];

/** The brief: it starts with the implement skill and holds everything a fresh pass needs. */
export function buildBrief(input: BriefInput): string {
  const parts = [
    "/implement the ticket below.",
    `## Ticket\n\n${input.ticketText.trim()}`,
    `## Stories it delivers\n\n${input.storyLines.length > 0 ? input.storyLines.join("\n") : "None."}`,
    `## Decided cards it cites\n\n${input.cards.length > 0 ? input.cards.map(cardSection).join("\n\n") : "None."}`,
    `## Checks\n\n${input.checks.length > 0 ? input.checks.map((c) => `- \`make ${c}\``).join("\n") : "None."}`,
    `## Card obligation\n\nThis build has a card obligation, \`${input.obligation}\`. Close it before you finish: record a decision for each choice no card gives, or record the cards you followed.`,
    `## Ports\n\nEvery server you or a test start takes its port from the range ${input.ports.first} to ${input.ports.last}. Never fix one port in code or in a test.`,
    `## Rules\n\n${RULES.map((rule) => `- ${rule}`).join("\n")}`,
    `## Last failure\n\n${input.failure === undefined ? "Nothing is done yet. This is the first pass." : input.failure}`,
  ];
  return `${parts.join("\n\n")}\n`;
}
