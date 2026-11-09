// Proposes a list of answers as ghost cards under a root. See #plan-answers, #map-ghost and
// #build-decision-card. Each answer is written as one unit, so a refused answer leaves none of its
// parts in the log. The decide check runs on the ghost's held links as on any card (#map-contract).
import type { Event } from "./fold";
import type { MapStore } from "./store";

/** One answer that no card gives. A decided answer also carries what the decide check needs. */
export type Answer = {
  id: string;
  title: string;
  why: string;
  body?: string;
  /** The card the answer refines; the root of the call when absent. */
  parent?: string;
  /** Each other card the answer rests on, with what the answer takes from it. */
  basis?: { card: string; why: string }[];
  /** Each option that was weighed and lost, with the reason it lost. */
  rejected?: { title: string; whyNot: string }[];
  /** The author's statement that no option was weighed. It is copied as given, never made up. */
  unchallenged?: string;
  /** When present, the card is moved to decided with this review condition as its kill criterion. */
  review?: string;
};

/** An answer that cannot be proposed. The message names it. */
export class AnswerRefused extends Error {}

/** The events that propose one answer, in the order the map folds them. */
function eventsOf(answer: Answer, root: string, who: string): Event[] {
  const rejected = answer.rejected ?? [];
  const events: Event[] = [
    {
      type: "added",
      id: answer.id,
      kind: "card",
      title: answer.title,
      why: answer.why,
      body: answer.body ?? "",
      parent: answer.parent ?? root,
      who,
      ...(answer.unchallenged !== undefined ? { unchallenged: answer.unchallenged } : {}),
    },
  ];
  for (const { card, why } of answer.basis ?? []) {
    events.push({ type: "linked", from: answer.id, to: card, link: "depends_on", why });
  }
  rejected.forEach((option, place) => {
    const id = `${answer.id}:opt${place}`;
    events.push(
      {
        type: "added",
        id,
        kind: "option",
        title: option.title,
        why: "",
        why_not: option.whyNot,
      },
      { type: "linked", from: id, to: answer.id, link: "alternative_to" },
    );
  });
  if (answer.review !== undefined) {
    events.push(
      { type: "killed", id: answer.id, form: "manual", text: answer.review },
      { type: "status_set", id: answer.id, status: "decided" },
    );
  }
  return events;
}

/**
 * Proposes each answer as a ghost card under the root, decided by `who`. Every id is checked
 * before anything is written; an answer the map refuses stops the rest with an error that names it.
 * Returns the ids of the cards it proposed.
 */
export function proposeAnswers(
  map: MapStore,
  answers: Answer[],
  root: string,
  who: string,
): string[] {
  const { nodes } = map.read().map;
  const seen = new Set<string>();
  for (const answer of answers) {
    const ids = [answer.id, ...(answer.rejected ?? []).map((_, n) => `${answer.id}:opt${n}`)];
    for (const id of ids) {
      if (nodes.has(id) || seen.has(id)) throw new AnswerRefused(`node ${id} exists in the map`);
      seen.add(id);
    }
  }
  const proposed: string[] = [];
  for (const answer of answers) {
    try {
      map.write(eventsOf(answer, root, who));
    } catch (error) {
      throw new AnswerRefused(`#${answer.id} cannot be proposed: ${(error as Error).message}`);
    }
    proposed.push(answer.id);
  }
  return proposed;
}
