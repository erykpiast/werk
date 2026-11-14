import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freshProject } from "../../../test/project";
import { openBoard } from "../../board/store";

const project = freshProject();
const boardPath = () => join(project.dir, ".werk", "board.jsonl");
const board = () => (existsSync(boardPath()) ? readFileSync(boardPath(), "utf8") : "");

async function plan(id: string, title = "A ticket", extra: object = {}) {
  const store = await openBoard(join(project.dir, ".werk"));
  store.write([{ type: "ticket_planned", id, title, ...extra }]);
}

describe("ticket list, move, archive and restore", () => {
  test("a planned ticket moved to blocked with a reason lists in blocked with it", async () => {
    await plan("s/1");
    const moved = project.run(["ticket", "move", "#s/1", "blocked", "--reason", "needs a card"]);
    expect(moved.code).toBe(0);
    expect(moved.out.trim()).toBe("s/1 is in blocked");
    const log = board().trim().split("\n");
    expect(JSON.parse(log[1] as string)).toMatchObject({
      type: "ticket_moved",
      to: "blocked",
      reason: "needs a card",
      actor: "agent",
    });
    const list = project.run(["ticket", "list"]);
    expect(list.out).toContain("s/1  blocked  needs a card  A ticket");
    const back = project.run(["ticket", "move", "s/1", "ready", "--reason", "card is in"]);
    expect(back.code).toBe(0);
    expect(project.run(["ticket", "list"]).out).toContain("s/1  ready  card is in");
  });

  test("a move from ready to done is refused with the rule, and the log does not grow", async () => {
    await plan("s/1");
    const before = board();
    const r = project.run(["ticket", "move", "s/1", "done", "--reason", "x"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("ready to done");
    expect(board()).toBe(before);
  });

  test("the command line refuses a move that only a loop makes", async () => {
    await plan("s/1");
    const before = board();
    const r = project.run(["ticket", "move", "s/1", "building", "--reason", "x"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("only between ready and blocked");
    expect(project.run(["ticket", "move", "s/1", "nowhere", "--reason", "x"]).code).toBe(1);
    expect(project.run(["ticket", "move", "s/9", "blocked", "--reason", "x"]).code).toBe(1);
    expect(board()).toBe(before);
  });

  test("archive and restore pair, with the actor and reason recorded", async () => {
    await plan("s/1");
    const archive = project.run(["ticket", "archive", "s/1", "--reason", "stop", "--actor", "you"]);
    expect(archive.code).toBe(0);
    expect(archive.out.trim()).toBe("s/1 archived from ready");
    const archived = JSON.parse(board().trim().split("\n")[1] as string);
    expect(archived).toMatchObject({ type: "ticket_archived", actor: "you", reason: "stop" });
    expect(project.run(["ticket", "list"]).out).toContain("archived by you: stop");
    const again = board();
    expect(project.run(["ticket", "archive", "s/1", "--reason", "again"]).code).toBe(1);
    expect(board()).toBe(again);
    expect(project.run(["ticket", "restore", "s/1", "--reason", "back"]).out.trim()).toBe(
      "s/1 is in ready",
    );
    const restored = board();
    const second = project.run(["ticket", "restore", "s/1", "--reason", "back"]);
    expect(second.code).toBe(1);
    expect(second.err).toContain("not archived");
    expect(board()).toBe(restored);
  });

  test("a second archive shows its own actor and reason, and a restore clears them", async () => {
    await plan("s/1");
    const archive = (reason: string, actor: string) =>
      project.run(["ticket", "archive", "s/1", "--reason", reason, "--actor", actor]);
    expect(archive("first", "you").code).toBe(0);
    expect(project.run(["ticket", "restore", "s/1", "--reason", "back"]).code).toBe(0);
    expect(archive("second", "agent").code).toBe(0);
    const listed = project.run(["ticket", "list"]).out;
    expect(listed).toContain("archived by agent: second");
    expect(listed).not.toContain("first");
    project.run(["ticket", "restore", "s/1", "--reason", "back"]);
    expect(project.run(["ticket", "list"]).out).not.toContain("archived by");
  });

  test("a restore of a number the board does not hold is refused and writes nothing", async () => {
    await plan("s/1");
    const before = board();
    const r = project.run(["ticket", "restore", "s/9", "--reason", "back"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("s/9");
    expect(board()).toBe(before);
  });

  test("an empty board lists no tickets, and a broken line warns", () => {
    expect(project.run(["ticket", "list"]).out).toContain("no tickets");
    writeFileSync(boardPath(), '{"type":"ticket_moved","id":"s/1","to":"done"}\n');
    expect(project.run(["ticket", "list"]).out).toContain("warning: board log line 1:");
  });

  test("a restore by a number restores the one archived ticket that ends in it", async () => {
    await plan("a/1");
    await plan("b/2");
    project.run(["ticket", "archive", "a/1", "--reason", "x"]);
    const r = project.run(["ticket", "restore", "1", "--reason", "back"]);
    expect(r.code).toBe(0);
    expect(r.out.trim()).toBe("a/1 is in ready");
  });

  test("a restore by a number that fits two or none is refused and writes nothing", async () => {
    await plan("a/1");
    await plan("b/1");
    project.run(["ticket", "archive", "a/1", "--reason", "x"]);
    project.run(["ticket", "archive", "b/1", "--reason", "x"]);
    const before = board();
    const two = project.run(["ticket", "restore", "1", "--reason", "back"]);
    expect(two.code).toBe(1);
    expect(two.err).toContain("more than one");
    const none = project.run(["ticket", "restore", "7", "--reason", "back"]);
    expect(none.code).toBe(1);
    expect(none.err).toContain("no archived ticket");
    expect(board()).toBe(before);
  });

  test("the list prints columns in board order, archived last, and --run limits it", async () => {
    await plan("a/1");
    await plan("b/1", "Other", { blockedBy: ["b/0"] });
    await plan("a/2");
    project.run(["ticket", "archive", "a/1", "--reason", "x"]);
    const store = await openBoard(join(project.dir, ".werk"));
    store.write([
      { type: "run_started", run: "r1", subtree: "a", pid: process.pid, stamp: { commit: "abc" } },
    ]);
    const all = project.run(["ticket", "list"]).out.trim().split("\n");
    expect(all.map((l) => l.split("  ")[0])).toEqual(["b/1", "a/2", "a/1"]);
    const one = project.run(["ticket", "list", "--run", "r1"]).out.trim().split("\n");
    expect(one.map((l) => l.split("  ")[0])).toEqual(["a/2", "a/1"]);
    expect(project.run(["ticket", "list", "--run", "nope"]).code).toBe(1);
  });
});
