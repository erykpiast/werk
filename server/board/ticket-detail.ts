// One ticket as its drawer draws it: the brief, the relations, the retries, the live log while it
// builds, and the cards its builds' decisions made. See #ui-board-drawer.
// Pure: the folded board, the folded map and the ticket text in, the detail out.
import type { MapState } from "../map/fold";
import { countedPasses, ticketPasses } from "../pipeline/cap-counter";
import { listOf, parseTicket } from "../ticket/parse";
import type { BoardState, BoardTicket } from "./fold";
import type { LogLine } from "./log-line";
import { foldPasses, type PassFacts, type PassTab } from "./pass-tabs";
import type { FailedPass, StatusFacts } from "./status-line";
import type { Column } from "./ticket-moves";

export type CardState = "proposal" | "accepted" | "gone";

export type DetailCard = { id: string; title?: string };

export type TicketDetail = {
  id: string;
  title: string;
  column: Column;
  reason: string;
  running: boolean;
  /** Who archived the ticket and why; present only for an archived ticket. */
  archive?: { actor: string; reason: string };
  /** The brief from the ticket file; absent when the file is missing. */
  brief?: { what: string; criteria: { text: string; done: boolean }[] };
  cites: DetailCard[];
  /** The tickets that block this one, each with its column; the column is absent for a ticket not on the board. */
  blockers: { id: string; column?: Column }[];
  /** The tickets that name this one as a blocker, each with its column. */
  blocks: { id: string; column: Column }[];
  /** The failed passes that count, and the cap of the latest build; absent before any build. */
  retries: { spent: number; cap?: number };
  touches: string[];
  checks: string[];
  /** What the status line of the ticket view reads. See #ui-board-status. */
  status: StatusFacts;
  /** Every pass of every build as a tab, oldest first; empty before any build. See #ui-board-pipeline. */
  passes: PassTab[];
  /** The summarised session log; present only while the ticket builds. */
  log?: LogLine[];
  /** Absent for a ticket that no build has started. */
  decisions?: {
    cards: { id: string; title: string; state: CardState }[];
    /** The cards the builds followed when they recorded no new decision. */
    followed: string[];
  };
};

/** What the cards of a ticket's builds are in the map: a ghost is a proposal, a missing card is gone. */
function cardState(map: MapState, id: string): CardState {
  const node = map.nodes.get(id);
  if (!node) return "gone";
  return node.ghost ? "proposal" : "accepted";
}

/** The make targets of the Checks section, as written. */
function checksOf(lines: string[]): string[] {
  return lines
    .map((line) => /^\s*[-*]\s+`?([^`]+?)`?\s*$/.exec(line)?.[1])
    .filter((check): check is string => check !== undefined && check !== "");
}

/** The facts of the status line: the state time, the latest build, its failed passes and the merge. */
function statusFacts(board: BoardState, ticket: BoardTicket, stage?: string): StatusFacts {
  const all = Object.entries(board.builds ?? {});
  const mine = all.filter(([, build]) => build.ticket === ticket.id);
  const latestIndex = mine.length - 1;
  const [buildId, latest] = mine[latestIndex] ?? [];
  const number = latestIndex + 1;
  const failures: FailedPass[] =
    buildId === undefined
      ? []
      : (board.passLog ?? [])
          .filter(
            (p) =>
              p.ticket === ticket.id &&
              p.build === buildId &&
              p.result === "red" &&
              p.stoppedBy === undefined,
          )
          .slice(-2)
          .map((p) => ({
            label: `${number} - ${p.pass}`,
            ...(p.gate ? { gate: p.gate } : {}),
            ...(p.class ? { class: p.class } : {}),
          }));
  return {
    ...(ticket.since ? { since: ticket.since } : {}),
    ...(latest
      ? {
          build: {
            number,
            ...(latest.ended ? { ended: latest.ended } : {}),
            ...(latest.endedAt ? { endedAt: latest.endedAt } : {}),
          },
        }
      : {}),
    ...(latest && latest.ended === undefined && ticket.column === "building"
      ? { livePass: `${number} - ${latest.passes + 1}`, ...(stage ? { stage } : {}) }
      : {}),
    failures,
    ...(ticket.mergeCommit ? { mergeCommit: ticket.mergeCommit } : {}),
  };
}

export function ticketDetail(input: {
  board: BoardState;
  map: MapState;
  id: string;
  /** The ticket file's text; undefined when no file holds it. */
  ticketText?: string;
  /** The summarised session log, used only while the ticket is building. */
  log?: LogLine[];
  /** The stage of the live pass, read from the pipeline log; used only while the ticket is building. */
  stage?: string;
  /** The pipeline steps of the log; those of other tickets' builds are ignored. */
  steps?: PassFacts["steps"];
  running: boolean;
}): TicketDetail | undefined {
  const { board, map, id, ticketText } = input;
  const ticket = board.tickets.get(id);
  if (!ticket) return undefined;

  const parsed = ticketText === undefined ? undefined : parseTicket("ticket", ticketText);
  const brief =
    parsed === undefined
      ? undefined
      : {
          what: (parsed.sections["What to build"] ?? []).join("\n").trim(),
          criteria: (parsed.sections["Acceptance criteria"] ?? []).flatMap((line) => {
            const match = /^\s*[-*]\s+(?:\[([ xX])\]\s+)?(.+?)\s*$/.exec(line);
            return match?.[2] ? [{ text: match[2], done: match[1]?.toLowerCase() === "x" }] : [];
          }),
        };

  const builds = Object.values(board.builds ?? {}).filter((build) => build.ticket === id);
  const { records, resetAfter } = ticketPasses(board.passLog ?? [], id, ticket.capResetAt ?? 0);
  const cap = builds[builds.length - 1]?.cap;
  const buildEntries = Object.entries(board.builds ?? {}).filter(([, b]) => b.ticket === id);
  const passes = foldPasses({
    builds: buildEntries.map(([buildId, b]) => ({
      id: buildId,
      passes: b.passes,
      ...(b.ended ? { ended: b.ended } : {}),
    })),
    records: (board.passLog ?? []).filter((p) => p.ticket === id),
    steps: input.steps ?? [],
    building: ticket.column === "building",
  });

  const made = (board.decisions ?? []).filter((d) => d.ticket === id && d.card !== undefined);
  const followed = new Set<string>();
  for (const obligation of Object.values(map.obligations ?? {})) {
    if (obligation.ticket === id && obligation.closed?.how === "followed") {
      for (const card of obligation.closed.cards) followed.add(card);
    }
  }

  return {
    id,
    title: ticket.title,
    column: ticket.column,
    reason: ticket.reason,
    running: input.running,
    ...(ticket.archive ? { archive: ticket.archive } : {}),
    ...(brief ? { brief } : {}),
    cites: listOf(parsed?.header.cites ?? Object.keys(ticket.cards ?? {}).join(",")).map((card) => {
      const node = map.nodes.get(card);
      return node ? { id: card, title: node.title } : { id: card };
    }),
    blockers: ticket.blockedBy.map((blocker) => {
      const found = board.tickets.get(blocker);
      return found ? { id: blocker, column: found.column } : { id: blocker };
    }),
    blocks: [...board.tickets.values()]
      .filter((other) => other.blockedBy.includes(id))
      .sort((a, b) => a.rank - b.rank)
      .map((other) => ({ id: other.id, column: other.column })),
    retries: {
      spent: countedPasses(records.slice(resetAfter)).length,
      ...(cap === undefined ? {} : { cap }),
    },
    touches: listOf(parsed?.header.touches),
    checks: checksOf(parsed?.sections.Checks ?? []),
    status: statusFacts(board, ticket, input.stage),
    passes,
    ...(ticket.column === "building" ? { log: input.log ?? [] } : {}),
    ...(builds.length === 0
      ? {}
      : {
          decisions: {
            cards: made.map((d) => {
              const card = d.card as string;
              return {
                id: card,
                title: map.nodes.get(card)?.title ?? d.rule,
                state: cardState(map, card),
              };
            }),
            followed: [...followed],
          },
        }),
  };
}
