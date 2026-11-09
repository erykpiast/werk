import { describe, expect, test } from "bun:test";
import { freshProject, seededAsync } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);
// The setup of a seed makes many calls, so it runs them in this process.
const setup = (...argv: string[]) => project.call(argv);

/** A decided card under `parent` that the person decides with no option, so it needs few words. */
async function decided(id: string, parent: string, dependsOn: [string, string][] = []) {
  await setup("add", id, "--title", id.toUpperCase(), "--parent", parent, "--who", "me");
  await setup("accept", id, "--actor", "you");
  for (const [to, why] of dependsOn) {
    await setup("link", id, to, "--type", "depends_on", "--why", why);
  }
  await setup("kill", id, "--form", "revisit");
  const result = await setup("status", id, "decided");
  expect(result.err).toBe("");
  expect(result.code).toBe(0);
}

describe("reopen and stale", () => {
  /** B and N hang off A; C hangs off B, K under B. A is reopened, then N is linked to A. */
  const base = async () => {
    await decided("a", "what");
    await decided("b", "what", [["a", "b shows what a charges for"]]);
    await decided("c", "what", [["b", "c takes the seat count of b"]]);
    await decided("k", "b");
  };
  const reopenA = () => run("reopen", "a", "--why", "Charging moves to usage.");
  const linkN = async () => {
    await setup("add", "n", "--title", "N", "--parent", "what");
    await setup("accept", "n", "--actor", "you");
    await setup("link", "n", "a", "--type", "depends_on", "--why", "n takes a");
  };
  const reopenedA = () =>
    seededAsync(project, "pair-shows-reopened", async () => {
      await seededAsync(project, "pair-shows", base);
      await setup("reopen", "a", "--why", "Charging moves to usage.");
      await linkN();
    });

  test("reopening A reports itself as invalidated and B as stale", async () => {
    await seededAsync(project, "pair-shows", base);
    const reopened = reopenA();
    expect(reopened.code).toBe(0);
    expect(reopened.out).toContain("#a is reopened as invalidated");
    expect(reopened.out).toContain("#b is stale");
  });

  test("reopening A marks B only, and a card linked after the reopen waits with no mark", async () => {
    await reopenedA();
    const list = run("stale");
    expect(list.code).toBe(0);
    expect(list.out).toMatch(/^stale #b B\n {2}STALE from #a, invalidated, \d{4}-\d{2}-\d{2}\n/);
    expect(list.out).toContain("Charging moves to usage.");
    expect(list.out).toContain("b -> a: b shows what a charges for");
    expect(list.out).not.toContain("stale #c");
    expect(list.out).not.toContain("stale #k");
    expect(list.out.indexOf("stale #b")).toBeLessThan(list.out.indexOf("waiting #n"));
    expect(list.out).toContain("waits for #a (open)");
  });

  test("the stale list filters by kind and by card", async () => {
    await reopenedA();
    expect(run("stale", "--kind", "waiting").out).not.toContain("stale #b");
    expect(run("stale", "--kind", "stale").out).not.toContain("waiting #n");
    expect(run("stale", "b").out).toContain("stale #b");
    expect(run("stale", "k").out.trim()).toBe("nothing is marked");
    expect(run("stale", "--kind", "nope").code).toBe(1);
  });

  test("a reopened card shows its marks and its waiting dependents on the card view", async () => {
    await reopenedA();
    const shown = run("show", "b").out;
    expect(shown).toContain("STALE from #a, invalidated");
    expect(shown).toContain("Charging moves to usage.");
    expect(shown).toContain("b -> a: b shows what a charges for");
    expect(shown).toContain("-> depends_on #a (reopened invalidated)");
    expect(shown).toContain("marks:");
    expect(run("show", "n").out).toContain("waiting: waits for #a (open)");
    expect(run("show", "what").out).toContain("stale");
  });

  test("a decide of a waiting card names the basis it waits on and a waiver does not end the wait", async () => {
    await seededAsync(project, "pair-waiting", async () => {
      await decided("a", "what");
      await decided("b", "what", [["a", "b takes a"]]);
      await setup("reopen", "a");
      await setup("add", "w", "--title", "W", "--parent", "what", "--who", "me");
      await setup("accept", "w", "--actor", "you");
      await setup("link", "w", "b", "--type", "depends_on", "--why", "w takes b");
      await setup("kill", "w", "--form", "revisit");
      await setup("status", "a", "decided");
    });
    const refused = run("status", "w", "decided");
    expect(refused.code).toBe(1);
    expect(refused.err).toContain("#b is stale");
    expect(run("waive", "w", "--fact", "basis", "--reason", "skip it").code).toBe(0);
    expect(run("status", "w", "decided").code).toBe(1);
    expect(run("show", "w").out).not.toContain("decided\nwhy");
  });

  test("a confirm of C listing B only is refused naming the link to D, and B and D clear it", async () => {
    await seededAsync(project, "pair-cd", async () => {
      await decided("a", "what");
      await decided("b", "what", [["a", "b takes a"]]);
      await decided("d", "what");
      await decided("c", "what", [
        ["b", "c shows the seat count of b"],
        ["d", "c prints the currency of d"],
      ]);
    });
    run("reopen", "b", "--why", "Seats are counted by month.");
    expect(run("rederive", "c", "--confirm", "b").err).toContain("basis does not hold");
    run("status", "b", "decided");
    const stale = run("stale").out;
    expect(stale.indexOf("stale #c")).toBeGreaterThanOrEqual(0);
    const refused = run("rederive", "c", "--confirm", "b");
    expect(refused.code).toBe(1);
    expect(refused.err).toContain("#c -> #d: c prints the currency of d");
    expect(refused.err).toContain("werk rederive c --confirm b,d");
    expect(run("rederive", "c").code).toBe(1);
    expect(run("rederive", "c", "--confirm", "#b,#d").code).toBe(0);
    expect(run("stale", "c").out.trim()).toBe("nothing is marked");
    const again = run("rederive", "c", "--confirm", "b");
    expect(again.code).toBe(0);
    expect(again.out).toContain("no stale mark");
  });

  test("rederive with the decided status confirms and decides, and a bad status is refused", async () => {
    await seededAsync(project, "pair-rejected", async () => {
      await decided("a", "what");
      await decided("b", "what", [["a", "b takes a"]]);
      await setup("reopen", "a", "--reason", "rejected");
      await setup("status", "a", "decided");
    });
    expect(run("rederive", "b", "--confirm", "a", "--status", "open").code).toBe(1);
    const done = run("rederive", "b", "--confirm", "a", "--status", "decided");
    expect(done.code).toBe(0);
    expect(done.out).toContain("confirmed and decided");
    expect(run("rederive", "nope").code).toBe(1);
  });

  test("reopen of an open card exits 1, a bad reason is refused, and postponed marks nothing", async () => {
    await seededAsync(project, "pair-open", async () => {
      await setup("add", "o", "--title", "O", "--parent", "what");
      await decided("a", "what");
      await decided("b", "what", [["a", "b takes a"]]);
    });
    expect(run("reopen", "o").code).toBe(1);
    expect(run("reopen", "a", "--reason", "later").code).toBe(1);
    const postponed = run("reopen", "a", "--reason", "postponed");
    expect(postponed.code).toBe(0);
    expect(postponed.out).not.toContain("stale");
    expect(run("reopen", "a").code).toBe(0);
  });
});
