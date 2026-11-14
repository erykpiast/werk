import { expect, test } from "bun:test";
import { fakeAgent, ok, sh, MAIN, withHome } from "./bind2-lib.ts";
import { decideRule, rule, scratch, shop, ticketFile } from "./bind2-20-lib.ts";

const promptOf = (args: string[]) => args[args.indexOf("--append-system-prompt") + 1] ?? "";

test("20.2 the agent prompt holds the instructions and only the decided build-rule titles", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = await shop(root);
      await ok(dir, "add", "order-export", "--title", "An order export holds every order");
      await rule(dir, "real-db", "Tests run against a real database", true);
      await rule(dir, "one-log", "Use one log per service", false);
      await ok(dir, "add", "json-lines", "--title", "Each log line is JSON", "--parent", "how");
      await decideRule(dir, "json-lines");
      const id = ticketFile(dir);
      const agent = fakeAgent(root, { builder: { replies: [[{ event: { type: "result" } }]] } });
      const pass = async () => {
        const r = await sh(dir, MAIN, ["build", id], { ...home.env, ...agent.env });
        expect(r.code, `${r.out}${r.err}`).toBe(0);
        return agent.launches().filter((l) => l.role === "builder").at(-1)?.args ?? [];
      };
      const prompt = promptOf(await pass());
      // The agent's own base prompt is not replaced: the werk text is appended after it.
      const args = agent.launches().at(-1)?.args ?? [];
      expect(args).not.toContain("--system-prompt");
      expect(prompt).toMatch(/^# werk: how to work with the decision map/);
      const titleAt = (t: string) => prompt.indexOf(t);
      expect(titleAt("Tests run against a real database")).toBeGreaterThan(prompt.indexOf("how to work with the decision map"));
      expect(titleAt("Each log line is JSON")).toBeGreaterThan(titleAt("Tests run against a real database"));
      expect(prompt).not.toContain("Use one log per service");
      expect(prompt).not.toMatch(/#(how|proj|map|agents|plan)-[a-z-]+/);
      await decideRule(dir, "one-log");
      const next = promptOf(await pass());
      for (const t of ["Tests run against a real database", "Use one log per service", "Each log line is JSON"]) expect(next).toContain(t);
    }),
  ));
