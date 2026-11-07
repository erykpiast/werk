import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshProject, seeded } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);
const person = "--actor";

let scratch: string;
let script: string;
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "werk-review-"));
  script = join(scratch, "script.json");
  process.env.WERK_AGENT_SCRIPT = script;
});
afterEach(() => {
  delete process.env.WERK_AGENT_SCRIPT;
  rmSync(scratch, { recursive: true, force: true });
});

const reviewer = (...steps: unknown[]) =>
  writeFileSync(script, JSON.stringify({ roles: { reviewer: { replies: [steps] } } }));
const records = (): { type: string; role: string; text?: string; command?: string }[] =>
  existsSync(`${script}.launches.jsonl`)
    ? readFileSync(`${script}.launches.jsonl`, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
const reviewLog = () => {
  const path = join(project.dir, ".werk", "reviews.log");
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};

async function until(done: () => boolean, what: string) {
  for (let i = 0; i < 300; i++) {
    if (done()) return;
    await Bun.sleep(50);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function real(id: string, extra: string[] = []) {
  run("add", id, "--title", id.toUpperCase(), "--parent", "what", "--body", "One.", ...extra);
  expect(run("accept", id, person, "you").code).toBe(0);
}

/** Q decided by you, and D that depends on Q, decided by `who`. Accepting a new Q amend marks D. */
function setup(who: "me" | "you") {
  seeded(project, who, () => build(who));
}

function build(who: "me" | "you") {
  real("q", ["--who", "you"]);
  run("add", "q:o", "--kind", "option", "--title", "O", "--why_not", "no");
  run("accept", "q:o", person, "you");
  run("link", "q:o", "q", "--type", "alternative_to");
  run("kill", "q", "--form", "revisit");
  expect(run("status", "q", "decided").err).toBe("");
  real("d", ["--who", who]);
  if (who === "you") {
    run("add", "d:o", "--kind", "option", "--title", "O", "--why_not", "no");
    run("accept", "d:o", person, "you");
    run("link", "d:o", "d", "--type", "alternative_to");
  }
  run("link", "d", "q", "--type", "depends_on", "--why", "d takes the price of q");
  run("kill", "d", "--form", "revisit");
  expect(run("status", "d", "decided").err).toBe("");
  expect(run("propose", "q", "--who", "me", "--why", "The seller decides.").code).toBe(0);
}

describe("the accept of an amend starts a reviewer", () => {
  test("returns before the reviewer finishes, and the prompt names each marked card", async () => {
    setup("me");
    reviewer({ run: { command: `sleep 1; touch ${join(scratch, "done")}` } });
    const accepted = run("accept", "q", person, "you");
    expect(accepted.code).toBe(0);
    expect(existsSync(join(scratch, "done"))).toBe(false);
    await until(() => existsSync(join(scratch, "done")), "the reviewer to finish");
    const launches = records().filter((r) => r.type === "launch");
    expect(launches.map((r) => r.role)).toEqual(["reviewer"]);
    const prompt = records().find((r) => r.type === "message")?.text ?? "";
    expect(prompt).toContain("#d");
    expect(prompt).toContain("#q");
  });

  test("the launch carries Sonnet, the Opus advisor, high effort and the instructions", async () => {
    setup("me");
    reviewer({ run: { command: "true" } });
    run("accept", "q", person, "you");
    await until(() => records().some((r) => r.type === "message"), "the prompt");
    const launch = records().find((r) => r.type === "launch") as unknown as { args: string[] };
    const after = (flag: string) => launch.args[launch.args.indexOf(flag) + 1];
    expect(after("--model")).toBe("claude-sonnet-5-5");
    expect(after("--effort")).toBe("high");
    expect(JSON.parse(after("--settings") as string)).toEqual({ advisorModel: "claude-opus-5-5" });
    expect(after("--append-system-prompt")).toContain("# Working with the decision map");
    const prompt = records().find((r) => r.type === "message")?.text ?? "";
    expect(prompt).toContain("#d");
  });

  test("a reviewer that confirms with the full list clears the mark", async () => {
    setup("me");
    reviewer({ run: { command: "werk rederive d --confirm q" } });
    run("accept", "q", person, "you");
    await until(() => records().some((r) => r.type === "run"), "the confirm");
    expect(run("stale", "d").out.trim()).toBe("nothing is marked");
  });

  test("a reviewer's proposal on a card the person decides stays pending and the mark stays", async () => {
    setup("you");
    reviewer({ run: { command: 'werk propose d --why "Reviewed wording."' } });
    run("accept", "q", person, "you");
    await until(() => records().some((r) => r.type === "run"), "the proposal");
    const shown = run("show", "d").out;
    expect(shown).toContain("{+Reviewed wording.+}");
    expect(run("stale", "d").out).toContain("STALE from #q, amended");
  });

  test("a scripted ask is denied and the output file holds the denial", async () => {
    setup("me");
    reviewer({ ask: { id: "ask-1", tool: "WebFetch", input: {} } });
    run("accept", "q", person, "you");
    await until(() => reviewLog().includes('"werk_exit"'), "the reviewer to end");
    expect(reviewLog()).toContain('"werk_denied"');
    expect(reviewLog()).toContain("WebFetch");
    expect(reviewLog()).toContain('"is_error":true');
  });

  test("the accept of a ghost or of a change to an open card starts no reviewer", async () => {
    reviewer({ run: { command: "true" } });
    run("add", "g", "--title", "G", "--parent", "what", "--body", "One.");
    expect(run("accept", "g", person, "you").code).toBe(0);
    real("o");
    expect(run("propose", "o", "--why", "Other.").code).toBe(0);
    expect(run("accept", "o", person, "you").code).toBe(0);
    await Bun.sleep(500);
    expect(records()).toEqual([]);
  });
});
