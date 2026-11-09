import { describe, expect, test } from "bun:test";
import { parseTicket } from "./parse";
import { blockedBy, cardsCited, setChecks, storiesDelivered } from "./set-checks";

const ticket = (name: string, cites = "", blocked = "", stories = "") =>
  parseTicket(
    name,
    `title: t\ncites: ${cites}\nblocked_by: ${blocked}\nstories: ${stories}\ntouches: m\n`,
  );

describe("set checks", () => {
  test("cards cited names each card no ticket cites", () => {
    const failures = cardsCited([ticket("01-a.md", "x")], ["x", "y"]);
    expect(failures.map((f) => f.detail)).toEqual(["no ticket cites #y"]);
  });

  test("stories delivered names an undelivered story and an unknown one", () => {
    const failures = storiesDelivered([ticket("01-a.md", "", "", "1, 9")], [1, 2]);
    expect(failures.map((f) => f.detail)).toEqual([
      "no ticket delivers story 2",
      "01-a.md lists story 9, which the spec lacks",
    ]);
  });

  test("a missing blocker names only the ticket that names it", () => {
    const failures = blockedBy([
      ticket("01-a.md"),
      ticket("02-b.md", "", "7"),
      ticket("03-c.md", "", "2"),
    ]);
    expect(failures.map((f) => f.ticket)).toEqual(["02-b.md"]);
  });

  test("a cycle is one failure naming both, and a waiter is not named", () => {
    const failures = blockedBy([
      ticket("01-a.md", "", "2"),
      ticket("02-b.md", "", "1"),
      ticket("03-c.md", "", "1"),
    ]);
    expect(failures).toHaveLength(1);
    expect(failures[0]?.ticket).toBe("01-a.md, 02-b.md");
  });

  test("a ticket that names itself is a cycle of one", () => {
    expect(blockedBy([ticket("01-a.md", "", "1")]).map((f) => f.ticket)).toEqual(["01-a.md"]);
  });

  test("a file with no number cannot be a blocker, and setChecks joins the three", () => {
    const failures = setChecks({
      tickets: [ticket("a.md", "x", "", "1"), ticket("02-b.md", "", "1", "")],
      cards: ["x"],
      stories: [1],
    });
    expect(failures.map((f) => f.ticket)).toEqual(["02-b.md"]);
  });
});
