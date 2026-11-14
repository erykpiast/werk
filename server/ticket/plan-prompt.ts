// The prompts of the two plan writers, built from data. See #plan-scope, #plan-reads-target,
// #plan-extend and #plan-ticket-shape. Pure: it joins text and holds no control flow of the plan.

/** A card of the plan scope or of the rest of the map. */
export type PromptCard = {
  id: string;
  title: string;
  status: string;
  why: string;
  body: string;
};

/** A scope card with its tier and built flag. */
export type PromptScopeCard = PromptCard & {
  /** 1 for the subtree and the cards it links, 2 for the rest of the scope. */
  tier: 1 | 2;
  built: boolean;
};

/** A card outside the scope, listed by id and title only. */
export type IndexCard = { id: string; title: string };

export type ExistingTicket = {
  /** The file name of the ticket. */
  file: string;
  /** The board column the ticket sits in. */
  column: string;
  archived: boolean;
  text: string;
};

type Common = {
  subtree: string;
  scope: PromptScopeCard[];
  /** Every other card of the map. */
  index: IndexCard[];
  /** The target repository's path, or undefined when the project has no target or an empty one. */
  target?: string;
  /** The path the writer writes its main output to. */
  outputFile: string;
  /** The path of the list of answers that no card gives. */
  answersFile: string;
};

export type SpecPromptInput = Common & {
  /** The text of the spec an earlier plan wrote, when there is one. */
  existingSpec?: string;
};

export type TicketPromptInput = Common & {
  spec: string;
  /** The folder the ticket files go into. */
  ticketFolder: string;
  existingTickets: ExistingTicket[];
  nextNumber: number;
  /** The first-tier cards that no done ticket covers and that a ticket must cite. */
  mustCite: string[];
  /** Every problem of the last attempt, on a retry. */
  problems?: string[];
  /** The make targets that a ticket may name as checks. */
  checks: string[];
  /** The path of the list of tickets that the writer dropped, each with a reason. */
  droppedFile: string;
};

const TIER_HEADINGS = {
  1: "## First-tier cards (the subtree and the cards it links)",
  2: "## Second-tier cards (context)",
} as const;

function cardText(card: PromptScopeCard): string {
  const built = card.built ? "built" : "not built";
  return [
    `### #${card.id} — ${card.title}`,
    `status: ${card.status}; ${built}`,
    `why: ${card.why}`,
    card.body,
  ]
    .filter((line) => line.trim() !== "")
    .join("\n");
}

function scopeSections(scope: PromptScopeCard[]): string[] {
  return ([1, 2] as const).map((tier) => {
    const cards = scope.filter((card) => card.tier === tier).map(cardText);
    return [TIER_HEADINGS[tier], ...(cards.length > 0 ? cards : ["(none)"])].join("\n\n");
  });
}

function indexSection(index: IndexCard[]): string {
  const lines = index.map((card) => `- #${card.id} — ${card.title}`);
  return [
    "## Other cards of the map (reference index: id and title only)",
    ...(lines.length > 0 ? lines : ["(none)"]),
  ].join("\n");
}

function targetSection(target: string | undefined): string {
  if (target === undefined) {
    return "## Target repository\n\nThis project has no target repository, or its target is empty. The plan works from the cards alone.";
  }
  return `## Target repository\n\nThe target repository is at ${target}. Read its code before you write. Only read it: write nothing there.`;
}

function common(input: Common, task: string): string[] {
  return [
    task,
    ...scopeSections(input.scope),
    indexSection(input.index),
    targetSection(input.target),
  ];
}

/** The prompt of the spec writer. */
export function specPrompt(input: SpecPromptInput): string {
  const task = [
    `# Task: write the spec of the subtree #${input.subtree}`,
    `Write the spec to ${input.outputFile}. It describes the current state of the code and what the subtree still needs, as numbered user stories under a user stories heading.`,
    `Write each answer that no card gives, as a JSON list of objects with id, title, why and body, to ${input.answersFile}. Write [] when there is none.`,
  ].join("\n\n");
  const sections = common(input, task);
  if (input.existingSpec !== undefined) {
    sections.push(`## Existing spec\n\n${input.existingSpec}`);
  }
  sections.push(
    "## Story numbers\n\nA story that still holds keeps its number. A new story takes the next number after the highest.",
  );
  return sections.join("\n\n");
}

function ticketLine(ticket: ExistingTicket): string {
  const archived = ticket.archived ? ", archived" : "";
  return `### ${ticket.file} (column: ${ticket.column}${archived})\n\n${ticket.text}`;
}

const STRUCTURE = [
  "A ticket starts with five header lines in this order: title, cites, blocked_by, stories, touches.",
  "Three sections follow in this order: `## What to build`, `## Acceptance criteria`, `## Checks`.",
  "Cites holds card ids. Blocked_by and stories hold numbers. Touches holds module names, never file paths.",
  "Acceptance criteria are lines that start with `- [ ]`. Checks are lines that name a make target.",
].join("\n");

/** The prompt of the ticket writer. */
export function ticketPrompt(input: TicketPromptInput): string {
  const task = [
    `# Task: write the tickets of the subtree #${input.subtree}`,
    `Write each ticket as a file in ${input.ticketFolder}. Write the list of answers that no card gives to ${input.answersFile}. Write the list of existing tickets that the writer drops, as a JSON list of objects with ticket (a number) and reason, to ${input.droppedFile}; write [] when none. Extend the existing tickets in place and write a new ticket only for what they do not cover.`,
  ].join("\n\n");
  const sections = common(input, task);
  sections.push(`## Spec\n\n${input.spec}`);
  sections.push(`## Ticket structure\n\n${STRUCTURE}`);
  sections.push(
    `## Checks a ticket may name\n\n${input.checks.map((check) => `- \`make ${check}\``).join("\n")}`,
  );
  sections.push(
    `## Existing tickets\n\n${input.existingTickets.length > 0 ? input.existingTickets.map(ticketLine).join("\n\n") : "(none)"}`,
  );
  sections.push(`## Next free ticket number\n\n${input.nextNumber}`);
  sections.push(
    `## Cards that a ticket must cite\n\n${input.mustCite.length > 0 ? input.mustCite.map((id) => `- #${id}`).join("\n") : "(none)"}`,
  );
  if (input.problems !== undefined && input.problems.length > 0) {
    sections.push(
      `## Problems of the last attempt\n\nFix each of these:\n\n${input.problems.map((p) => `- ${p}`).join("\n")}`,
    );
  }
  return sections.join("\n\n");
}
