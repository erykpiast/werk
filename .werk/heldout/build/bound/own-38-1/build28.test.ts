// Held-out steps of build/28: the merge loop at the command line (`werk run`), with scripted agents and a
// target repository whose check and builder are shell scripts that wait on the main line.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { loadEventTypes } from "../server/map/load-events";
import {
  boardEvents, boardOf, builderBriefs, cleanup, column, flag, flagText, git, mainFile, mergedOrder,
  movesOf, project28, runToEnd, spawnRun, until,
} from "./lib28";

setDefaultTimeout(300000);
await loadBoardEventTypes();
await loadEventTypes();
afterAll(cleanup);

describe("28", () => {
  test("28.1 a red check at the merge merges anyway and files a follow-up", async () => {
    const c = await project28("b28-1", {
      files: { "shared.txt": "mode=normal\n" },
      tickets: [
        { n: 1, title: "Quiet mode", touches: "quiet" },
        { n: 2, title: "Add greeting", touches: "greeting" },
      ],
      // The greeting ticket's check is green in its own build: it waits until the quiet ticket is merged,
      // and its own tree does not hold the quiet ticket. The merged tree holds both, and that is red.
      check: `case "$br" in
werk-ticket/app/2) wait_for 'git show main:shared.txt | grep -q mode=quiet';;
esac
if grep -q mode=quiet shared.txt && [ -f greeting.txt ]; then echo GREETING_IN_QUIET_MODE; exit 1; fi
exit 0`,
      build: `case "$br" in
werk-ticket/app/1) printf 'mode=quiet\\n' > shared.txt;;
werk-ticket/app/2) printf 'hello\\n' > greeting.txt;;
esac`,
    });
    const r = await runToEnd(c, ["run", "app", "--cap", "1"]);
    const ev = boardEvents(c);

    // The ticket is done, and the main line holds its work.
    expect(column(c, "app/2")).toBe("done");
    expect(mainFile(c, "greeting.txt")).toBe("hello\n");
    expect(mainFile(c, "shared.txt")).toBe("mode=quiet\n");

    // The merged event names the red check.
    const merged = ev.find((e) => e.type === "ticket_merged" && e.id === "app/2");
    expect(merged).toBeDefined();
    expect(JSON.stringify(merged?.red)).toContain("test");

    // One new follow-up ticket for that merge.
    const planned = ev.filter((e) => e.type === "ticket_planned" && e.id !== "app/1" && e.id !== "app/2");
    expect(planned.length).toBe(1);
    const followId = planned[0]?.id as string;
    expect(planned[0]?.source).toBe("app/2");
    expect(r.err).not.toContain("no follow-up");

    const folder = join(c.map, "plans", "app", "tickets");
    const file = readdirSync(folder).find((f) => f.includes("follow-up"));
    expect(file).toBeDefined();
    const text = readFileSync(join(folder, file as string), "utf8");
    // It names make test with the tail of its output.
    expect(text).toContain("make test");
    expect(text).toContain("GREETING_IN_QUIET_MODE");
    // It cites the same cards as the merged ticket, and has make test as its check.
    expect(text).toContain("cites: a, b");
    const checks = text.split("## Checks")[1] ?? "";
    expect(checks).toContain("`make test`");

    // It is ready and waits on no other ticket, when it appears on the board.
    const lines = readFileSync(join(c.map, "board.jsonl"), "utf8").split("\n").filter(Boolean);
    const firstBuild = lines.findIndex((l) => {
      const e = JSON.parse(l);
      return e.type === "build_started" && e.id === followId;
    });
    const upTo = firstBuild === -1 ? lines.length : firstBuild;
    const state = foldBoard(`${lines.slice(0, upTo).join("\n")}\n`).board.tickets.get(followId);
    expect(state?.column).toBe("ready");
    expect(state?.blockedBy ?? []).toEqual([]);
  });

  test("28.2 two tickets that append to one list both merge with no conflict pass", async () => {
    const base = "one\ntwo\nthree\n";
    const c = await project28("b28-2", {
      files: { "list.txt": base },
      tickets: [
        { n: 1, title: "Add alpha", touches: "alpha" },
        { n: 2, title: "Add beta", touches: "beta" },
      ],
      // Both tickets are green before either merges: A waits for B's commit, B waits for A's merge.
      check: `case "$br" in
werk-ticket/app/1) wait_for 'git show werk-ticket/app/2:list.txt | grep -qx beta';;
werk-ticket/app/2) wait_for 'git show main:list.txt | grep -qx alpha';;
esac
exit 0`,
      build: `case "$br" in
werk-ticket/app/1) grep -qx alpha list.txt || echo alpha >> list.txt;;
werk-ticket/app/2) grep -qx beta list.txt || echo beta >> list.txt;;
esac`,
    });
    const r = await runToEnd(c, ["run", "app", "--cap", "2"]);
    expect(r.err).toBe("");
    expect(column(c, "app/1")).toBe("done");
    expect(column(c, "app/2")).toBe("done");
    for (const id of ["app/1", "app/2"]) {
      const moves = movesOf(c, id).map((m) => m.to);
      const at = moves.indexOf("merging");
      expect(at).toBeGreaterThan(-1);
      expect(moves.slice(at)).not.toContain("building");
      expect(boardEvents(c).filter((e) => e.type === "build_started" && e.id === id).length).toBe(1);
    }
    const lines = mainFile(c, "list.txt").split("\n").filter((l) => l !== "");
    expect(lines.slice(0, 3)).toEqual(["one", "two", "three"]);
    expect(lines.slice(3).sort()).toEqual(["alpha", "beta"]);
  });

  test("28.3 a clash with a merged ticket sends the ticket back to building", async () => {
    const c = await project28("b28-3", {
      files: { "config.txt": "mode=base\nname=x\n" },
      tickets: [
        { n: 1, title: "Alpha mode", touches: "alpha" },
        { n: 2, title: "Beta mode", touches: "beta" },
      ],
      check: `case "$br" in
werk-ticket/app/1) wait_for 'git show werk-ticket/app/2:config.txt | grep -q mode=beta';;
werk-ticket/app/2) wait_for 'git show main:config.txt | grep -q mode=alpha';;
esac
exit 0`,
      build: `case "$br" in
werk-ticket/app/1) printf 'mode=alpha\\nname=x\\n' > config.txt;;
werk-ticket/app/2)
  if grep -q '<<<<<<<' config.txt; then
    echo "HEAD=$(git rev-parse HEAD) MERGE=$(git rev-parse -q --verify MERGE_HEAD) MAIN=$(git rev-parse main) LOG=$(git log --format=%s HEAD | tr '\\n' '|')" >> $FLAGS/pass.log
  fi
  printf 'mode=beta\\nname=x\\n' > config.txt;;
esac`,
    });
    const r = await runToEnd(c, ["run", "app", "--cap", "3"]);
    expect(r.err).toBe("");
    // A merged first.
    expect(mergedOrder(c)[0]).toBe("app/1");
    // B went from merging back to building, with the clash as the reason.
    const moves = movesOf(c, "app/2");
    const back = moves.findIndex((m, i) => m.to === "building" && moves[i - 1]?.to === "merging");
    expect(back).toBeGreaterThan(-1);
    expect(moves[back]?.reason).toContain("config.txt");
    // The next pass started on B's own branch with the main line's tip merged in.
    const pass = flagText(c, "pass.log").trim().split("\n")[0] ?? "";
    expect(pass).not.toBe("");
    const main = /MAIN=(\w+)/.exec(pass)?.[1];
    expect(main).toBeDefined();
    expect(/MERGE=(\w+)/.exec(pass)?.[1]).toBe(main);
    expect(pass).toContain("werk build app/2: pass 1");
    // Its brief names config.txt as conflicted and shows the conflict output.
    const brief = builderBriefs(c).find((t) => t.includes("the merge queue sent the ticket back"));
    expect(brief).toBeDefined();
    const failure = (brief as string).split("## Last failure")[1] ?? "";
    expect(failure).toContain("config.txt");
    expect(failure).toContain("git could not merge");
    expect(failure).toMatch(/conflict/i);
    // After the pass B merges.
    expect(column(c, "app/2")).toBe("done");
    expect(mainFile(c, "config.txt")).toBe("mode=beta\nname=x\n");
  });
  test("28.4 a ticket that is green after a conflict pass merges before an earlier ticket", async () => {
    const c = await project28("b28-4", {
      files: { "config.txt": "mode=base\nname=x\n" },
      // A (app/1) and B (app/3) change one line; C (app/2) is earlier in the queue than B; D (app/4) has a
      // slow merge, so the loop is busy with D while B and C wait in the queue.
      tickets: [
        { n: 1, title: "Alpha mode", touches: "alpha" },
        { n: 2, title: "Add c", touches: "c" },
        { n: 3, title: "Beta mode", touches: "beta" },
        { n: 4, title: "Add d", touches: "d" },
      ],
      check: `case "$br" in
werk-ticket/app/1) wait_for 'git show werk-ticket/app/3:config.txt | grep -q mode=beta';;
werk-ticket/app/3) wait_for 'git show main:config.txt | grep -q mode=alpha';;
werk-ticket/app/4) wait_for '[ -f $FLAGS/b2 ]';;
werk-ticket/app/2) wait_for '[ -f $FLAGS/dmerge ]';;
esac
if [ "$br" = HEAD ] && [ -f d.txt ] && [ ! -f $FLAGS/release-d ]; then
  touch $FLAGS/dmerge
  wait_for '[ -f $FLAGS/release-d ]'
fi
exit 0`,
      build: `case "$br" in
werk-ticket/app/1) printf 'mode=alpha\\nname=x\\n' > config.txt;;
werk-ticket/app/2) echo c > c.txt;;
werk-ticket/app/4) echo d > d.txt;;
werk-ticket/app/3)
  if grep -q '<<<<<<<' config.txt; then
    touch $FLAGS/b2
    wait_for '[ -f $FLAGS/release-b ]'
  fi
  printf 'mode=beta\\nname=x\\n' > config.txt;;
esac`,
    });
    const p = spawnRun(c, ["run", "app", "--cap", "3"]);
    const out = new Response(p.stdout).text();
    const err = new Response(p.stderr).text();
    try {
      // B went back to building after A merged; C and D wait behind the busy loop.
      await until("C and D in merging, B in building", () => {
        const b = boardOf(c);
        return (
          b.tickets.get("app/2")?.column === "merging" &&
          b.tickets.get("app/4")?.column === "merging" &&
          b.tickets.get("app/3")?.column === "building"
        );
      });
      expect(mergedOrder(c)).toEqual(["app/1"]);
      expect(movesOf(c, "app/3").some((m, i, all) => m.to === "building" && all[i - 1]?.to === "merging")).toBe(true);
      flag(c, "release-b");
      await until("B in merging", () => column(c, "app/3") === "merging");
      // C and B both wait in the queue, behind D whose merge is slow.
      expect(column(c, "app/2")).toBe("merging");
      expect(column(c, "app/4")).toBe("merging");
      flag(c, "release-d");
      await p.exited;
    } finally {
      flag(c, "release-b");
      flag(c, "release-d");
      p.kill();
    }
    await out;
    const stderr = await err;
    expect(stderr).toBe("");
    const order = mergedOrder(c);
    expect(order.length).toBe(4);
    expect(order.indexOf("app/3")).toBeLessThan(order.indexOf("app/2"));
    for (const id of ["app/1", "app/2", "app/3", "app/4"]) expect(column(c, id)).toBe("done");
    expect(mainFile(c, "config.txt")).toBe("mode=beta\nname=x\n");
  });

  test("28.5 a ticket that conflicts ten times in a row is parked as stuck", async () => {
    // X1..X10 (app/1..app/10) change one line, one after the other. T (app/11) changes the same line and
    // conflicts at each merge: its check waits until the next X is merged. U (app/12) needs T. V (app/13) is
    // independent and is held until T is parked.
    const xs = Array.from({ length: 10 }, (_, i) => i + 1);
    const c = await project28("b28-5", {
      files: { "config.txt": "mode=0\n" },
      tickets: [
        ...xs.map((n) => ({ n, title: `Mode ${n}`, touches: `x${n}`, blockedBy: n === 1 ? [] : [n - 1] })),
        { n: 11, title: "Tee", touches: "tee" },
        { n: 12, title: "Needs tee", touches: "u", blockedBy: [11] },
        { n: 13, title: "Independent", touches: "v" },
      ],
      check: `n=\${br#werk-ticket/app/}
case "$br" in
werk-ticket/app/11)
  cur=$(git show main:config.txt)
  k=\${cur#mode=}
  touch $FLAGS/t-wait-$k
  wait_for '[ "$(git show main:config.txt)" != "$cur" ]';;
werk-ticket/app/13) wait_for '[ -f $FLAGS/released-v ]';;
werk-ticket/app/[0-9]|werk-ticket/app/10) wait_for "[ -f $FLAGS/t-wait-$((n-1)) ]";;
esac
exit 0`,
      build: `n=\${br#werk-ticket/app/}
case "$br" in
werk-ticket/app/11) printf 'mode=T\\n' > config.txt;;
werk-ticket/app/[0-9]|werk-ticket/app/10) printf 'mode=%s\\n' "$n" > config.txt;;
werk-ticket/app/13) echo v > v.txt;;
esac`,
    });
    const p = spawnRun(c, ["run", "app", "--cap", "2"]);
    const out = new Response(p.stdout).text();
    const err = new Response(p.stderr).text();
    try {
      await until("T parked", () => column(c, "app/11") === "blocked", 240000);
      flag(c, "released-v");
      await p.exited;
    } finally {
      flag(c, "released-v");
      p.kill();
    }
    await out;
    expect(await err).toBe("");
    const ev = boardEvents(c);
    // T went back to building nine times and was parked at the tenth conflict.
    const moves = movesOf(c, "app/11");
    const backs = moves.filter((m, i) => m.to === "building" && moves[i - 1]?.to === "merging");
    expect(backs.length).toBe(10);
    const last = moves[moves.length - 1];
    expect(last?.to).toBe("blocked");
    expect(last?.reason).toStartWith("stuck:");
    expect(last?.reason).toContain("10 times");
    expect(mergedOrder(c)).not.toContain("app/11");
    // The ticket that needs T stays blocked and is never built.
    expect(column(c, "app/12")).toBe("blocked");
    expect(ev.some((e) => e.type === "build_started" && e.id === "app/12")).toBe(false);
    // The loop goes on with tickets that do not need T.
    expect(column(c, "app/13")).toBe("done");
    for (const n of [1, 10]) expect(column(c, `app/${n}`)).toBe("done");
    const parkedAt = ev.findIndex((e) => e.type === "ticket_moved" && e.id === "app/11" && e.to === "blocked");
    const vAt = ev.findIndex((e) => e.type === "ticket_merged" && e.id === "app/13");
    expect(vAt).toBeGreaterThan(parkedAt);
    const ended = ev.find((e) => e.type === "run_ended");
    expect(JSON.stringify(ended?.parked)).toContain("app/11");
    expect(JSON.stringify(ended?.waiting)).toContain("app/12");
  });
});
