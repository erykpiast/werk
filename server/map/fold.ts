// The fold core of the map. See #map-log, #map-fold-replay and #map-log-refuse.
// It holds no list of event types: each type module registers its own fold rule and write check.

import type { ResolvedOp } from "./block-diff";

export type Event = { type: string } & Record<string, unknown>;

/** One kill criterion of a card: the form, the words it needs, and its state. See #map-kill. */
export type Criterion = {
  form: "metric" | "manual" | "no-metric" | "revisit";
  /** The words of the form, by name: source, metric, threshold, window, minSample, text, reason, reviewDate. */
  words: Record<string, string>;
  /** A rejected option that stands as the fallback when the criterion fires. */
  fallback?: string;
  state: "monitored" | "unmonitored" | "fired";
  detail?: string;
};

/** The one change staged on a real node, waiting for the person. See #map-proposal and #map-remove. */
export type Pending = {
  title?: string;
  why?: string;
  /** The new body, spelled by `ops`; absent when the proposal leaves the body alone. */
  body?: string;
  ops?: ResolvedOp[];
  who?: string;
  noBasis?: string;
  unchallenged?: string;
  /** A new reason for a depends_on link, by the card it points at. See #map-proposal-reason. */
  links?: Record<string, string>;
  /** A staged removal. It is the whole change: a removal never shares a card with a change of words. */
  removal?: { reparent: boolean };
};

export type NodeKind = "card" | "option" | "source" | "excerpt";

/** Where an excerpt's words were said: one spoken message of a conversation. See #map-excerpt-pointer. */
export type Quote = {
  words: string;
  conversation: string;
  session: string;
  /** The zero-based position of the message among all lines of the chat log. */
  line: number;
  start: number;
  end: number;
  speaker: "person" | "agent";
  at: string;
};

export type Node = {
  id: string;
  kind: NodeKind;
  title: string;
  why: string;
  body: string;
  status: string;
  /** The card this one refines. Roots, options, sources and excerpts have none. */
  parent?: string;
  /** A proposed node that nobody accepted. */
  ghost: boolean;
  /** Who decides: you, me or prototype. */
  who?: string;
  /** The reason a decide check may skip the basis or the option; each is a recorded waiver. */
  noBasis?: string;
  unchallenged?: string;
  /** An option's reason for losing. */
  whyNot?: string;
  /** A source's address and its finding. */
  url?: string;
  finding?: string;
  /** An excerpt's words and pointer. */
  quote?: Quote;
  /** The kill criteria in the order they were recorded. */
  kill?: Criterion[];
  /** The card obligation that an add answers. */
  obligation?: string;
  /** The clock tick at which the parent link was made. See `tick`. */
  parentAt?: number;
  /** The clock tick at which a ghost was accepted. A link of a card is no older than this. */
  liveAt?: number;
  /** The clock tick of the card's last confirm of a stale mark. */
  confirmedAt?: number;
  /** The change that waits for the person's accept or discard. */
  pending?: Pending;
};

export type LinkType = "refines" | "depends_on" | "supported_by" | "alternative_to";

/** A link between two nodes. A refines link is the parent of a card and is kept in `parent`. */
export type Link = {
  from: string;
  to: string;
  type: LinkType;
  why: string;
  /** The clock tick at which the link was made. A reason change keeps it. */
  at?: number;
};

export type ChangeReason = "invalidated" | "rejected" | "postponed" | "amended";

/** A change to a card that its dependents and children may need to review. See #map-marks. */
export type Change = {
  id: string;
  reason: ChangeReason;
  /** The text typed with the change; the trace shows it. */
  why: string;
  date: string;
  /** The clock tick of the change. */
  at: number;
};

/** One note on the thread of a card id. `seq` is the line of the log that holds it. */
export type Note = { seq: number; id: string; by: "agent" | "person"; text: string };

/** The place in a thread where a discarded id was proposed again. `seq` is the log line of the new add. */
export type Marker = { seq: number; id: string };

/** One node a removal took, with the live node that followed it so a restore puts it back in place. */
export type TakenNode = { node: Node; before?: string };

/** The record of one removal in force. See #map-restore. */
export type Removal = {
  /** The card or option the removal named. */
  id: string;
  taken: TakenNode[];
  /** The children that the reparent choice lifted, with the parent link each one had. */
  lifted: { id: string; parentAt?: number }[];
  /** The parent the lifted children went to. */
  liftedTo?: string;
};

/**
 * The folded map. Nodes and notes keep the order of the log; links keep the order they were made.
 * `gone` holds the ids a discard took out, so the next add of one of them puts a marker in its thread.
 * `removals`, `outBy` and `outLinks` hold what removals took, apart from the live nodes and links.
 */
export type MapState = {
  nodes: Map<string, Node>;
  links: Link[];
  notes: Note[];
  markers: Marker[];
  gone: Set<string>;
  /** The changes that can mark other cards, in the order they were made. */
  changes: Change[];
  /** A counter that orders links, changes and confirms. It is not stored in the log. */
  clock: number;
  /** The removals in force, by the id each one named. */
  removals: Map<string, Removal>;
  /** For each node that is out: the id of the removal that took it. */
  outBy: Map<string, string>;
  /** The links with an end out. They go live again when both ends are in. */
  outLinks: Link[];
  /** The card obligations of builds, by id. No card shows one. */
  obligations?: Record<string, Obligation>;
};

/** A card obligation: what one build owes the map. It belongs to no card. See #build-card-obligation. */
export type Obligation = {
  build: string;
  ticket: string;
  cards: string[];
  /** How the obligation closed, and the cards it names; absent while it is open. */
  closed?: { how: "followed" | "decided"; cards: string[] };
};

export type EventType = {
  type: string;
  /** Returns the rule that the event breaks against the map, or undefined when it holds. */
  check: (map: MapState, event: Event) => string | undefined;
  /** Applies an event that passed its check. `line` is the log line of the event, 0 before it is written. */
  apply: (map: MapState, event: Event, line?: number) => void;
  /** The event may name a node that is out. Only a restore does. */
  allowsOut?: boolean;
};

/** A line of the log that the fold did not apply, with the rule it broke. */
export type SetAside = { line: number; rule: string };

export type Folded = { map: MapState; setAside: SetAside[] };

const eventTypes = new Map<string, EventType>();

/** A second registration of a type replaces the first. */
export function registerEventType(eventType: EventType): void {
  eventTypes.set(eventType.type, eventType);
}

export function clearEventTypes(): void {
  eventTypes.clear();
}

export function emptyMap(): MapState {
  return {
    nodes: new Map(),
    links: [],
    notes: [],
    markers: [],
    gone: new Set(),
    changes: [],
    clock: 0,
    removals: new Map(),
    outBy: new Map(),
    outLinks: [],
  };
}

/** The next tick of the map's clock. A mark holds only for links older than the change it came from. */
export function tick(map: MapState): number {
  map.clock += 1;
  return map.clock;
}

/** The rule that an event breaks against the map, or undefined. Used by the fold and by a write. */
export function checkEvent(map: MapState, event: Event): string | undefined {
  const eventType = eventTypes.get(event.type);
  if (!eventType) return `unknown event type ${JSON.stringify(event.type)}`;
  if (!eventType.allowsOut) {
    const out = namesRemoved(map, event);
    if (out !== undefined) return out;
  }
  return eventType.check(map, event);
}

/** The node fields of an event: the node it acts on, the ends of a link and the parent it names. */
const NODE_FIELDS = ["id", "from", "to", "parent"];

/** The refusal for an event that names a node that is out, or undefined. See #map-restore. */
function namesRemoved(map: MapState, event: Event): string | undefined {
  for (const field of NODE_FIELDS) {
    const id = event[field];
    const root = typeof id === "string" ? map.outBy.get(id) : undefined;
    if (typeof id === "string" && root !== undefined) {
      return id === root
        ? `#${id} is removed: restore #${id} first`
        : `#${id} went out with the removal of #${root}: restore #${root} first`;
    }
  }
  return undefined;
}

/** Checks one event and applies it. Returns the rule it breaks, or undefined when applied. */
export function applyEvent(map: MapState, event: Event, line = 0): string | undefined {
  const rule = checkEvent(map, event);
  if (rule !== undefined) return rule;
  (eventTypes.get(event.type) as EventType).apply(map, event, line);
  return undefined;
}

export function parseLine(text: string): Event | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return "line is not valid JSON";
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "line is not a JSON object";
  }
  if (typeof (value as { type?: unknown }).type !== "string") return "event has no type";
  return value as Event;
}

/** Folds the whole log from its first line. A line that breaks a rule is set aside and the rest folds. */
export function foldLog(text: string): Folded {
  const map = emptyMap();
  const setAside: SetAside[] = [];
  for (const [index, raw] of text.split("\n").entries()) {
    if (raw.trim() === "") continue;
    const event = parseLine(raw);
    const rule = typeof event === "string" ? event : applyEvent(map, event, index + 1);
    if (rule !== undefined) setAside.push({ line: index + 1, rule });
  }
  return { map, setAside };
}

/** The log lines to append for events that all pass in order against the folded log, or the refusal. */
export function planWrite(
  logText: string,
  events: Event[],
): { ok: true; lines: string[] } | { ok: false; rule: string } {
  const { map } = foldLog(logText);
  for (const [index, event] of events.entries()) {
    const rule = applyEvent(map, event);
    if (rule !== undefined) {
      const where = events.length > 1 ? `event ${index + 1} of ${events.length}: ` : "";
      return { ok: false, rule: `${where}${rule}` };
    }
  }
  return { ok: true, lines: events.map((event) => JSON.stringify(event)) };
}
