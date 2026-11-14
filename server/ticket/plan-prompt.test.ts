import { describe, expect, test } from "bun:test";
import {
  type PromptScopeCard,
  specPrompt,
  type TicketPromptInput,
  ticketPrompt,
} from "./plan-prompt";

const card = (id: string, tier: 1 | 2, built = false): PromptScopeCard => ({
  id,
  tier,
  built,
  title: `Title of ${id}`,
  status: "decided",
  why: `why ${id}`,
  body: `body ${id}`,
});

const base = {
  subtree: "app",
  scope: [card("second", 2), card("first", 1), card("done", 1, true)],
  index: [{ id: "elsewhere", title: "Elsewhere" }],
  outputFile: "/out/spec.md",
  answersFile: "/out/answers.json",
};

describe("specPrompt", () => {
  test("every first-tier card comes before every second-tier card", () => {
    const text = specPrompt(base);
    expect(text.indexOf("body first")).toBeLessThan(text.indexOf("body second"));
    expect(text.indexOf("body done")).toBeLessThan(text.indexOf("body second"));
  });
  test("a card shows its full text, status and built flag; an index card shows id and title only", () => {
    const text = specPrompt(base);
    expect(text).toContain(
      "### #done — Title of done\nstatus: decided; built\nwhy: why done\nbody done",
    );
    expect(text).toContain("status: decided; not built");
    expect(text).toContain("- #elsewhere — Elsewhere");
    expect(text).not.toContain("why elsewhere");
  });
  test("a prompt with no target says so, and one with a target names its path", () => {
    expect(specPrompt(base)).toContain("no target repository");
    const text = specPrompt({ ...base, target: "/repos/app" });
    expect(text).toContain("/repos/app");
    expect(text).not.toContain("no target repository");
  });
  test("the existing spec and the story numbering rule appear", () => {
    expect(specPrompt(base)).not.toContain("## Existing spec");
    const text = specPrompt({ ...base, existingSpec: "1. A story" });
    expect(text).toContain("## Existing spec\n\n1. A story");
    expect(text).toContain("keeps its number");
    expect(text).toContain("next number after the highest");
  });
  test("empty tiers and an empty index read as none", () => {
    const text = specPrompt({ ...base, scope: [], index: [] });
    expect(text.match(/\(none\)/g)?.length).toBe(3);
  });
});

describe("ticketPrompt", () => {
  const input: TicketPromptInput = {
    ...base,
    spec: "1. Story one",
    ticketFolder: "/out/tickets",
    existingTickets: [
      { file: "01-a.md", column: "done", archived: false, text: "title: A" },
      { file: "02-b.md", column: "ready", archived: true, text: "title: B" },
    ],
    nextNumber: 3,
    mustCite: ["first"],
    checks: ["test", "lint"],
    droppedFile: "/out/dropped.json",
  };
  test("it lists each existing ticket with its column, archived ones marked, and the next number", () => {
    const text = ticketPrompt(input);
    expect(text).toContain("### 01-a.md (column: done)");
    expect(text).toContain("### 02-b.md (column: ready, archived)");
    expect(text).toContain("## Next free ticket number\n\n3");
  });
  test("it holds the spec, the structure, the checks and the cards to cite", () => {
    const text = ticketPrompt(input);
    expect(text).toContain("1. Story one");
    expect(text).toContain("## What to build");
    expect(text).toContain("- `make test`");
    expect(text).toContain("- #first");
    expect(text).toContain("/out/tickets");
    expect(text).toContain("/out/dropped.json");
  });
  test("a retry names each problem and a first attempt has no problem section", () => {
    expect(ticketPrompt(input)).not.toContain("Problems of the last attempt");
    expect(ticketPrompt({ ...input, problems: [] })).not.toContain("Problems of the last attempt");
    const text = ticketPrompt({ ...input, problems: ["01-a.md: no title", "set: card x uncited"] });
    expect(text).toContain("- 01-a.md: no title");
    expect(text).toContain("- set: card x uncited");
  });
  test("no tickets and nothing to cite read as none", () => {
    const text = ticketPrompt({ ...input, existingTickets: [], mustCite: [], target: "/r" });
    expect(text.match(/\(none\)/g)?.length).toBe(2);
    expect(text).toContain("/r");
  });
});
