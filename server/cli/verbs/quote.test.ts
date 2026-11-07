import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { said, writeChat } from "../../../test/chat-lines";
import { freshProject } from "../../../test/project";

const project = freshProject();

/** The uniqueness worked example: M3 is "We pick a grid.", M7 is "the grid wins, and the grid is faster.". */
function writeExample() {
  const lines = Array.from({ length: 12 }, (_, i) => said(`filler ${i}`, { speaker: "agent" }));
  lines[3] = said("We pick a grid.");
  lines[7] = said("the grid wins, and the grid is faster.");
  lines[9] = said("aaa");
  lines[10] = { ...said("zebra stripes"), kind: "tool result" };
  writeChat(project, lines);
  project.run(["add", "x", "--title", "X", "--why", "w"]);
}

describe("quote", () => {
  test("words that occur once give one excerpt with its pointer", () => {
    writeExample();
    const r = project.run(["quote", "x", "chat", "pick a grid"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("x:ex0");
    expect(r.out).toContain("message 3");
    expect(r.out).toContain("span 3 to 14");
    const event = JSON.parse(
      readFileSync(project.logPath, "utf8").trim().split("\n").at(-1) as string,
    );
    expect(event).toMatchObject({
      type: "quoted",
      id: "x:ex0",
      card: "x",
      words: "pick a grid",
      conversation: "chat",
      session: "s1",
      line: 3,
      start: 3,
      end: 14,
      speaker: "person",
    });
  });

  test("the other cases refuse by name and write nothing", () => {
    writeExample();
    const before = readFileSync(project.logPath, "utf8");
    const cases: [string, string][] = [
      ["grid", "2 messages"],
      ["the grid", "2 matches in message 7"],
      ["aa", "2 matches in message 9"],
      ["zebra", "no exact match"],
    ];
    for (const [words, rule] of cases) {
      const r = project.run(["quote", "x", "chat", words]);
      expect(r.code).toBe(1);
      expect(r.err).toContain(rule);
    }
    expect(readFileSync(project.logPath, "utf8")).toBe(before);
  });

  test("the words can come with the text flag, and a second quote takes the next number", () => {
    writeExample();
    expect(project.run(["quote", "x", "chat", "--text", "pick a grid"]).code).toBe(0);
    expect(project.run(["quote", "x", "chat", "--text", "wins"]).out).toContain("x:ex1");
  });

  test("words both ways, or neither, exit 2", () => {
    writeExample();
    expect(project.run(["quote", "x", "chat", "a", "--text", "a"]).code).toBe(2);
    expect(project.run(["quote", "x", "chat"]).code).toBe(2);
  });

  test("a match in a line with no session refuses", () => {
    writeChat(project, [{ speaker: "person", at: "t", session: "", kind: "spoken", text: "seat" }]);
    project.run(["add", "x", "--title", "X", "--why", "w"]);
    const r = project.run(["quote", "x", "chat", "seat"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("no speaker, time or session");
  });

  test("an unreadable line counts for the position and holds no quote", () => {
    writeChat(project, ["not json", { ...said("seat"), kind: "mystery" }, said("seat of power")]);
    project.run(["add", "x", "--title", "X", "--why", "w"]);
    expect(project.run(["quote", "x", "chat", "seat"]).out).toContain("message 2");
  });

  test("an unknown card is refused", () => {
    writeExample();
    expect(project.run(["quote", "zz", "chat", "pick a grid"]).code).toBe(1);
  });

  test("a conversation name with a path is refused", () => {
    writeExample();
    const r = project.run(["quote", "x", "../x", "pick a grid"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("not a conversation name");
  });

  test("show lists the excerpt as proposed; accept makes it real; discard drops it", () => {
    writeExample();
    project.run(["quote", "x", "chat", "pick a grid"]);
    const proposed = project.run(["show", "x"]).out;
    expect(proposed).toContain("Say");
    expect(proposed).toContain('x:ex0 (proposed)  person: "pick a grid"');
    expect(proposed).toContain("(held)");
    expect(project.run(["accept", "x", "--actor", "you"]).out).toContain("#x:ex0");
    const real = project.run(["show", "x"]).out;
    expect(real).toContain('x:ex0  person: "pick a grid"');
    expect(real).not.toContain("(held)");
  });

  test("discarding the ghost card drops its excerpt", () => {
    writeExample();
    project.run(["quote", "x", "chat", "pick a grid"]);
    expect(project.run(["discard", "x"]).out).toContain("#x:ex0");
    expect(project.run(["show", "x:ex0"]).code).toBe(1);
  });

  test("a plain add and a change of an excerpt are refused; a note works", () => {
    writeExample();
    project.run(["quote", "x", "chat", "pick a grid"]);
    expect(project.run(["add", "y:ex0", "--kind", "excerpt", "--title", "T"]).code).toBe(1);
    expect(project.run(["retitle", "x:ex0", "T"]).code).toBe(1);
    expect(project.run(["edit", "x:ex0", "--body", "b"]).code).toBe(1);
    project.run(["accept", "x", "--actor", "you"]);
    expect(project.run(["retitle", "x:ex0", "T"]).code).toBe(1);
    expect(project.run(["say", "x:ex0", "n"]).code).toBe(0);
  });
});

describe("convos and recall", () => {
  test("convos prints the name, session, turns and last activity", () => {
    writeChat(project, [
      said("hi"),
      said("hello", { speaker: "agent", at: "2026-02-02T00:00:00Z" }),
    ]);
    const r = project.run(["convos"]);
    expect(r.out).toContain("chat  session s1  turns 1  last 2026-02-02T00:00:00Z");
  });

  test("recall with grep prints only messages that hold the term", () => {
    writeChat(project, [
      said("We bill per seat"),
      said("and per project"),
      said("a Seat is a user"),
    ]);
    const r = project.run(["recall", "chat", "--grep", "seat"]);
    expect(r.code).toBe(0);
    expect(r.out.trim().split("\n")).toEqual([
      "0 person: We bill per seat",
      "2 person: a Seat is a user",
    ]);
  });

  test("recall takes a session id or a session prefix; two grep flags both must match", () => {
    writeChat(project, [said("one seat"), said("two seat project")]);
    expect(project.run(["recall", "s1", "--tail", "1"]).out).toContain("two seat project");
    expect(project.run(["recall", "chat", "--grep", "seat", "--grep", "project"]).out.trim()).toBe(
      "1 person: two seat project",
    );
  });

  test("recall shows context and tools only when asked", () => {
    writeChat(project, [
      said("a"),
      { ...said("ran"), kind: "tool call", speaker: "agent" },
      said("seat"),
    ]);
    expect(project.run(["recall", "chat"]).out).not.toContain("ran");
    expect(project.run(["recall", "chat", "--tools"]).out).toContain("[tool call] ran");
    expect(
      project.run(["recall", "chat", "--grep", "seat", "--context", "2", "--tools"]).out,
    ).toContain("0 person: a");
    expect(project.run(["recall", "chat", "--grep", "seat", "--context"]).out).toContain(
      "0 person: a",
    );
  });

  test("recall refuses a path, an unknown reference and a bad number", () => {
    writeChat(project, [said("a")]);
    expect(project.run(["recall", "../x"]).err).toContain("not a conversation name");
    expect(project.run(["recall", "nosuch"]).code).toBe(1);
    expect(project.run(["recall", "what"]).err).toContain("home card");
    expect(project.run(["recall", "chat", "--tail", "x"]).code).toBe(1);
  });
});
