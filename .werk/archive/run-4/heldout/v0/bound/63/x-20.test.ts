import { expect, test } from "bun:test";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { CHECKOUT, folder, scratch, sh, werk, withHome, withServer, MAIN } from "./b-lib.ts";
import { agentEnv, sendChat } from "./x-lib.ts";

const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;
const ok = async (dir: string, ...args: string[]) => {
  const r = await werk(dir, ...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")} failed: exit ${r.code}: ${both(r).trim()}`);
  return r;
};
const scriptOf = (home: { dir: string }) => join(home.dir, "fake-script.json");
type Launch = { role: string; args: string[]; path: string };
const launches = (home: { dir: string }): Launch[] => {
  const file = `${scriptOf(home)}.launches.jsonl`;
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.kind === "launch");
};
const appended = (l: Launch) => l.args[l.args.indexOf("--append-system-prompt") + 1] ?? "";

/** The environment of a person's terminal and of the server: the scripted fake agent for every role. */
function fakeEnv(home: { dir: string; env: Record<string, string> }) {
  const env = agentEnv(home);
  const event = { type: "result", subtype: "success", is_error: false, result: "done" };
  const roles = Object.fromEntries(["chat", "builder", "build", "diagram"].map((r) => [r, { replies: [[{ event }], [{ event }], [{ event }]] }]));
  writeFileSync(scriptOf(home), JSON.stringify({ roles }));
  return env;
}
/** The person starts a build pass for a ticket of the project. */
async function buildPass(dir: string, env: Record<string, string>, ticket = "t1") {
  const r = await sh(dir, MAIN, ["build", ticket], env);
  if (r.code !== 0 && /unknown verb/.test(both(r))) throw new Error(`werk build: ${both(r).trim()}`);
  return r;
}
/** Decides a build rule under the root of the build rules. */
async function rule(dir: string, id: string, title: string, decide = true) {
  await ok(dir, "add", id, "--title", title, "--parent", "how");
  await ok(dir, "edit", id, "--who", "me");
  await ok(dir, "edit", id, "--no-basis", "a root of its own");
  await ok(dir, "kill", id, "--form", "revisit");
  await ok(dir, "accept", id, "--actor", "you");
  if (decide) await ok(dir, "status", id, "decided");
}

test("20.1 an agent in another project runs werk and reaches that project's map", () =>
  scratch((root) =>
    withHome(async (home) => {
      const shop = join(root, "shop");
      await folder(shop, [["shop-card", "A card of the shop"]]);
      const env = fakeEnv(home);
      await buildPass(shop, env);
      const launch = launches(home)[0];
      expect(launch, "no agent was started").toBeDefined();
      const first = (launch as Launch).path.split(delimiter)[0] as string;
      expect(lstatSync(join(first, "werk")).isFile()).toBe(true);
      // The agent runs the command "werk" from the start folder of the pass and sees the cards of Shop.
      const listed = Bun.spawnSync([join(first, "werk"), "show"], { cwd: shop, env: { ...process.env, PATH: (launch as Launch).path } });
      expect(listed.stdout.toString()).toContain("shop-card");
      // The person's own terminal has no launcher named werk from werk.
      const own = Bun.spawnSync(["sh", "-c", "command -v werk"], { env: { ...process.env } }).stdout.toString().trim();
      expect(own.startsWith(first)).toBe(false);
    }),
  ));

test("20.2 the agent prompt holds the instructions and only the decided build-rule titles", () =>
  scratch((root) =>
    withHome(async (home) => {
      const shop = join(root, "shop");
      await folder(shop, []);
      await ok(shop, "add", "order-export", "--title", "An order export holds every order");
      await rule(shop, "real-db", "Tests run against a real database");
      await rule(shop, "one-log", "Use one log per service", false);
      await rule(shop, "json-log", "Each log line is JSON");
      const env = fakeEnv(home);
      await buildPass(shop, env);
      const first = launches(home)[0] as Launch;
      expect(first, "no agent was started").toBeDefined();
      expect(first.args).not.toContain("--system-prompt");
      const text = appended(first);
      expect(text.startsWith("# werk: how to work with the decision map")).toBe(true);
      const at = (s: string) => text.indexOf(s);
      expect(at("Tests run against a real database")).toBeGreaterThan(at("how to work with the decision map"));
      expect(at("Each log line is JSON")).toBeGreaterThan(at("Tests run against a real database"));
      expect(text).not.toContain("Use one log per service");
      expect(text).not.toMatch(/#(how|agents|map|proj|ui|cc)-[a-z-]+/);
      // The person decides the open rule and starts the next pass.
      await ok(shop, "status", "one-log", "decided");
      await buildPass(shop, env);
      const next = appended(launches(home)[1] as Launch);
      for (const title of ["Tests run against a real database", "Use one log per service", "Each log line is JSON"]) expect(next).toContain(title);
    }),
  ));

test("20.3 a project with no decided build rule gets no list, and a diagram agent gets no instructions", () =>
  scratch((root) =>
    withHome(async (home) => {
      const shop = join(root, "shop");
      await folder(shop, []);
      await rule(shop, "open-rule", "Use one log per service", false);
      const env = fakeEnv(home);
      await withServer(shop, env, async (s) => {
        const reply = await sendChat(s.url, "hello");
        expect(reply.status, "the chat message starts no conversation").toBeLessThan(300);
        const chat = await (async () => {
          for (const end = Date.now() + 5000; Date.now() < end; await Bun.sleep(100)) {
            const l = launches(home).find((x) => x.role === "chat");
            if (l) return l;
          }
          throw new Error("the chat agent did not start");
        })();
        const text = appended(chat);
        expect(text).toContain("# werk: how to work with the decision map");
        expect(text).not.toContain("decided build rules");
        expect(text).not.toContain("Use one log per service");
        // A product-diagram agent in the same project.
        const diagram = await sh(shop, MAIN, ["diagram"], env);
        expect(diagram.code, both(diagram)).toBe(0);
        const last = launches(home).find((x) => x.role === "diagram") as Launch;
        expect(appended(last)).not.toContain("how to work with the decision map");
        expect(appended(last)).not.toContain("Use one log per service");
      });
    }),
  ));

test("20.4 in another project the test-scope subagent comes with the agent and nothing is written to the project", () =>
  scratch((root) =>
    withHome(async (home) => {
      const shop = join(root, "shop");
      await folder(shop, []);
      mkdirSync(join(shop, ".claude", "agents"), { recursive: true });
      const env = fakeEnv(home);
      await buildPass(shop, env);
      const first = launches(home)[0] as Launch;
      expect(first, "no agent was started").toBeDefined();
      const agents = JSON.parse(first.args[first.args.indexOf("--agents") + 1] ?? "{}");
      expect(agents["test-scope"]).toBeDefined();
      expect(readdirSync(join(shop, ".claude", "agents"))).toEqual([]);
      // A conversation in werk's own checkout: the instructions come one time only.
      await withServer(CHECKOUT, env, async (s) => {
        expect((await sendChat(s.url, "hello")).status).toBeLessThan(300);
        const chat = launches(home).find((x) => x.role === "chat") as Launch;
        expect(chat, "the chat agent did not start").toBeDefined();
        expect(appended(chat).split("# werk: how to work with the decision map").length - 1).toBe(0);
      });
    }),
  ));

function copyOfCheckout(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-x-lint-")));
  cpSync(CHECKOUT, dir, { recursive: true, verbatimSymlinks: true, filter: (src) => !/(^|\/)(\.werk-heldout|node_modules|\.git|dist|coverage|test-results)$/.test(src) });
  return dir;
}
const make = (cwd: string, target: string) => Bun.spawnSync(["make", target], { cwd, env: { ...process.env, CI: "true" } });
const text = (r: { stdout: Buffer; stderr: Buffer }) => `${r.stdout}${r.stderr}`;

test("20.5 lint fails when the repository's subagent entry is a copy", () => {
  const dir = copyOfCheckout();
  try {
    const entry = join(dir, ".claude/agents/test-scope.md");
    const target = lstatSync(entry).isSymbolicLink() ? readFileSync(join(dir, ".claude/agents", "test-scope.md"), "utf8") : null;
    expect(target, "the entry is not a link to the shipped definition").not.toBeNull();
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    const before = make(dir, "lint");
    expect(before.exitCode, text(before)).toBe(0);
    // The developer replaces the link with a plain copy of the same file.
    const link = Bun.spawnSync(["readlink", entry]).stdout.toString().trim();
    unlinkSync(entry);
    writeFileSync(entry, target as string);
    const during = make(dir, "lint");
    expect(during.exitCode).not.toBe(0);
    expect(text(during)).toMatch(/test-scope\.md[^\n]*plain file/);
    // The developer restores the link and runs make lint again.
    unlinkSync(entry);
    symlinkSync(link, entry);
    const after = make(dir, "lint");
    expect(after.exitCode, text(after)).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
