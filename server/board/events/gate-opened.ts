// The event that records a gate opening for the person on a run's digest. See #build-run-digest and
// #val-heldout-g2. A run opens G2 once; a later run on a new tip opens it again.
import { type BoardEventType, type DigestSection, registerBoardEventType } from "../fold";
import { wordOf } from "../tickets";

export const GATES = ["G2"] as const;

function sectionsRule(sections: unknown): string | undefined {
  if (!Array.isArray(sections) || sections.length === 0) return "a gate opens on a digest";
  for (const item of sections) {
    const section = item as Partial<DigestSection> | null;
    if (typeof section?.title !== "string" || section.title === "") {
      return "every digest section has a title";
    }
    if (!Array.isArray(section.lines) || !section.lines.every((l) => typeof l === "string")) {
      return "every digest section lists its lines as text";
    }
  }
  return undefined;
}

export const gateOpened: BoardEventType = {
  type: "gate_opened",
  check(board, event) {
    const run = wordOf(event, "run");
    if (run === "") return "a gate opening names its run";
    if (!board.runs?.[run]) return `run ${run} has no start`;
    const gate = wordOf(event, "gate");
    if (!(GATES as readonly string[]).includes(gate)) return `a gate is ${GATES.join(" or ")}`;
    if (board.gates?.some((g) => g.run === run && g.gate === gate)) {
      return `run ${run} already opened ${gate}`;
    }
    if (wordOf(event, "subtree") === "") return "a gate opening names its subtree";
    if (wordOf(event, "commit") === "") return "a gate opening names the tip of the main line";
    return sectionsRule(event.sections);
  },
  apply(board, event) {
    board.gates ??= [];
    board.gates.push({
      gate: wordOf(event, "gate"),
      run: wordOf(event, "run"),
      subtree: wordOf(event, "subtree"),
      commit: wordOf(event, "commit"),
      sections: event.sections as DigestSection[],
    });
  },
};

registerBoardEventType(gateOpened);
