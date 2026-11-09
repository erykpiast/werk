// The held-out steps of one ticket: their shape, the prompts that go to the step author, the reading of
// its replies, and the choice of the steps whose source card changed. See #val-heldout-steps and
// #val-heldout-fresh. Pure: it reads and writes no file and starts no agent.
import type { BriefCard, DecidedCard } from "./brief";

/** One held-out step: plain Given/When/Then text and the version of each card it was written from. */
export type Step = {
  id: string;
  text: string;
  /** The version of each source card when the step was written. */
  cards: Record<string, number>;
  /** Why the step is not run; absent while it may run. */
  notRun?: string;
  /** Why the step left the gate for good; a step that has left is never run again. */
  left?: string;
};

export type StepsFile = { ticket: string; steps: Step[] };

const RULES = `A step is plain text in Given, When, Then form. It names a user action or a thing the user sees.
It never names a selector, a file or a function, and it never says that something is missing, not built yet or does nothing yet.
Every step must stay true when later tickets add to the product.`;

function cardText(card: BriefCard): string {
  return `#${card.id} — ${card.title}\nwhy: ${card.why}\n${card.body}`;
}

/** The prompt that asks the step author for the steps of a ticket. It holds the brief and the cards, never code. */
export function authorPrompt(input: {
  ticketText: string;
  cards: BriefCard[];
  decidedCards: DecidedCard[];
}): string {
  return `You write the held-out steps of one ticket. You have no tools and you never see the code.

${RULES}
For each entry point the ticket adds or changes (an address a user types or reloads, or a command typed in a shell), write one step that reaches it directly and one step that reaches a near miss that the product does not have. The near-miss step names what the user sees, for example a not-found message, never an error.

## Ticket

${input.ticketText}

## Cited cards

${input.cards.map(cardText).join("\n\n")}

## Every decided card

${input.decidedCards.map((card) => `#${card.id} — ${card.title}`).join("\n")}

Reply with one JSON object and nothing else:
{"steps":[{"text":"Given ...\\nWhen ...\\nThen ...","cards":["<id of each cited card the step comes from>"]}]}`;
}

/** The prompt that sends one step back to the step author, with the current text of its source cards. */
export function rewritePrompt(input: { step: Step; cards: BriefCard[] }): string {
  return `A held-out step was written from cards that have changed since. You have no tools and you never see the code.

${RULES}

## The step

${input.step.text}

## Its source cards as they are now

${input.cards.map(cardText).join("\n\n")}

Rewrite the step from the current cards. When the cards no longer ask for the behaviour of the step, drop it.
Reply with one JSON object and nothing else: {"text":"Given ...\\nWhen ...\\nThen ..."} or {"drop":true}`;
}

/** The JSON object in a reply: the whole text, or the first fenced block. Undefined when none parses. */
function jsonOf(reply: string | undefined): Record<string, unknown> | undefined {
  if (reply === undefined) return undefined;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(reply);
  for (const candidate of [reply.trim(), fenced?.[1]?.trim()]) {
    if (candidate === undefined) continue;
    try {
      const value: unknown = JSON.parse(candidate);
      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {}
  }
  return undefined;
}

/**
 * The steps in the author's reply, each bound to the current version of its source cards. A card that
 * the ticket does not cite is dropped from a step; a step that names none is bound to every cited card.
 * An empty list means the reply gave no usable step.
 */
export function parseAuthored(reply: string | undefined, cited: Record<string, number>): Step[] {
  const list = jsonOf(reply)?.steps;
  if (!Array.isArray(list)) return [];
  const steps: Step[] = [];
  for (const item of list) {
    const text = (item as { text?: unknown } | null)?.text;
    if (typeof text !== "string" || text.trim() === "") continue;
    const named = (item as { cards?: unknown }).cards;
    const ids = Array.isArray(named)
      ? named.filter((id) => typeof id === "string" && id in cited)
      : [];
    const sources = ids.length > 0 ? (ids as string[]) : Object.keys(cited);
    steps.push({
      id: `s${steps.length + 1}`,
      text: text.trim(),
      cards: Object.fromEntries(sources.map((id) => [id, cited[id] as number])),
    });
  }
  return steps;
}

/** What the author did with one stale step: new text, a drop, or nothing usable. */
export type Rewrite = { text: string } | "drop" | undefined;

export function parseRewrite(reply: string | undefined): Rewrite {
  const object = jsonOf(reply);
  if (object?.drop === true) return "drop";
  const text = object?.text;
  return typeof text === "string" && text.trim() !== "" ? { text: text.trim() } : undefined;
}

/** The steps with a source card whose version differs from the one the step recorded. */
export function staleSteps(file: StepsFile, versions: (id: string) => number): Step[] {
  return file.steps.filter((step) =>
    Object.entries(step.cards).some(([id, version]) => versions(id) !== version),
  );
}

/** The steps after one stale step was answered: rewritten at the current versions, dropped, or marked not run. */
export function applyRewrite(
  file: StepsFile,
  step: Step,
  rewrite: Rewrite,
  versions: (id: string) => number,
): StepsFile {
  const steps: Step[] = [];
  for (const kept of file.steps) {
    if (kept.id !== step.id) {
      steps.push(kept);
    } else if (rewrite === "drop") {
    } else if (rewrite === undefined) {
      steps.push({
        ...kept,
        notRun: "the step author gave no rewrite of a step whose card changed",
      });
    } else {
      const { notRun: _cleared, ...rest } = kept;
      steps.push({
        ...rest,
        text: rewrite.text,
        cards: Object.fromEntries(Object.keys(kept.cards).map((id) => [id, versions(id)])),
      });
    }
  }
  return { ...file, steps };
}
