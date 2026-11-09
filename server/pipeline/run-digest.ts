// The digest of a run: the one page that G2 opens on. See #build-run-digest and #val-heldout-g2.
// Pure: the run loop gathers the facts and this module orders them into sections and lines.
import type { BoardDecision, BoardQuestion, BoardRuling, DigestSection } from "../board/fold";
import type { Stamp } from "./fold";
import { type Measures, measureLines } from "./run-measures";
import { type ReviewGroup, reviewLines } from "./run-review";

/** The title of each section, in the order the digest lists them. */
export const DIGEST_TITLES = [
  "Questions only you can answer",
  "Parked tickets",
  "Decisions and rulings",
  "Run review",
  "Merged tickets",
  "Tickets not built",
  "Tests that merged red",
  "Held-out evidence",
  "Measures",
] as const;

/** One step of the final held-out run, with the ticket that owns it. */
export type HeldOutEvidence = {
  ticket: string;
  step: string;
  result: "green" | "red" | "not-run";
  /** The first line of the step's text. */
  title?: string;
  reason?: string;
};

export type FinalHeldOut =
  | { ran: true; commit: string; evidence: HeldOutEvidence[] }
  | { ran: false; reason: string };

export type DigestInput = {
  questions: BoardQuestion[];
  parked: { id: string; reason: string }[];
  /** For each parked ticket, the tickets that wait on it, directly or through others. */
  waitingOn: Record<string, string[]>;
  decisions: BoardDecision[];
  rulings: BoardRuling[];
  review?: ReviewGroup[];
  merged: { id: string; passes: number; usd: number }[];
  unbuilt: string[];
  /** Names the budget when the budget was why tickets were not built. */
  unbuiltReason?: string;
  /** Each merged ticket's tests that were red on the base too, so its check counted green. */
  maskedRed: { ticket: string; tests: string[] }[];
  heldOut: FinalHeldOut;
  stamp: Stamp;
  measures: Measures;
};

/** The tickets that wait on a ticket: every ticket that a chain of blockers leads from it to. */
export function waitingOn(tickets: { id: string; blockedBy: string[] }[], from: string): string[] {
  const held = new Set([from]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of tickets) {
      if (!held.has(t.id) && t.blockedBy.some((b) => held.has(b))) {
        held.add(t.id);
        grew = true;
      }
    }
  }
  held.delete(from);
  return [...held];
}

export function stampText(stamp: Stamp): string {
  return `${stamp.commit.slice(0, 7)}${stamp.hash ? `+${stamp.hash}` : ""}`;
}

const orNone = (lines: string[]) => (lines.length === 0 ? ["none"] : lines);
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

function question(q: BoardQuestion): string[] {
  return [
    `${q.ticket}: ${oneLine(q.question)} (${oneLine(q.reason)})`,
    ...q.options.map((o) => `  - ${oneLine(o.label)}${o.why ? `: ${oneLine(o.why)}` : ""}`),
  ];
}

function decision(d: BoardDecision): string {
  const chosen = d.options[d.chosen]?.label ?? "";
  return `${d.id}: ${oneLine(d.rule)} (question: ${oneLine(d.question)}; chosen: ${oneLine(chosen)})`;
}

function heldOutLines(heldOut: FinalHeldOut): string[] {
  if (!heldOut.ran) return [`the final held-out run did not run: ${oneLine(heldOut.reason)}`];
  const { evidence } = heldOut;
  const of = (result: HeldOutEvidence["result"]) => evidence.filter((e) => e.result === result);
  const line = (e: HeldOutEvidence) =>
    `  ${e.ticket} ${e.step}${e.title ? `: ${oneLine(e.title)}` : ""}${e.reason ? ` (${oneLine(e.reason).slice(0, 200)})` : ""}`;
  const red = of("red");
  const notRun = of("not-run");
  return [
    `final tree ${heldOut.commit.slice(0, 7)}: ${of("green").length} green, ${red.length} red, ${notRun.length} not run`,
    ...(red.length > 0 ? ["red:", ...red.map(line)] : []),
    ...(notRun.length > 0 ? ["not run:", ...notRun.map(line)] : []),
  ];
}

/** The sections of a run digest, in the stated order. A section with nothing in it says none. */
export function buildDigest(input: DigestInput): DigestSection[] {
  const [t0, t1, t2, t3, t4, t5, t6, t7, t8] = DIGEST_TITLES;
  const parked = input.parked.map((p) => {
    const waiting = input.waitingOn[p.id] ?? [];
    return `${p.id}: ${oneLine(p.reason)}; ${waiting.length === 0 ? "no ticket waits on it" : `waiting on it: ${waiting.join(", ")}`}`;
  });
  const unbuilt =
    input.unbuilt.length === 0
      ? []
      : [...(input.unbuiltReason ? [oneLine(input.unbuiltReason)] : []), ...input.unbuilt];
  return [
    { title: t0, lines: orNone(input.questions.flatMap(question)) },
    { title: t1, lines: orNone(parked) },
    {
      title: t2,
      lines: orNone([
        ...input.decisions.map(decision),
        ...input.rulings.map((r) => `${r.ticket} ${r.line}: ${r.ruling}: ${oneLine(r.reason)}`),
      ]),
    },
    { title: t3, lines: orNone(input.review ? reviewLines(input.review) : []) },
    {
      title: t4,
      lines: orNone(
        input.merged.map(
          (m) => `${m.id}: ${m.passes} ${m.passes === 1 ? "pass" : "passes"}, $${m.usd.toFixed(2)}`,
        ),
      ),
    },
    { title: t5, lines: orNone(unbuilt) },
    {
      title: t6,
      lines: orNone(input.maskedRed.map((m) => `${m.ticket}: ${m.tests.join(", ")}`)),
    },
    { title: t7, lines: heldOutLines(input.heldOut) },
    {
      title: t8,
      lines: [`pipeline ${stampText(input.stamp)}`, ...measureLines(input.measures)],
    },
  ];
}

/** The digest as text for a terminal: each title, then its lines. */
export function digestText(sections: DigestSection[]): string[] {
  return sections.flatMap((s) => [`${s.title}:`, ...s.lines.map((l) => `  ${l}`)]);
}
