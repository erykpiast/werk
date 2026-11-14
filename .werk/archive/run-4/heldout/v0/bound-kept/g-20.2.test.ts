import { expect, test } from "bun:test";
import { allRoles, appended, buildPass, rule } from "./g-20-lib.ts";
import { card, withHome, withMap, ok } from "./g-lib.ts";

test("20.2 the agent prompt holds the instructions and only the decided build-rule titles", () =>
  withMap((dir) =>
    withHome(async (home) => {
      await card(dir, "order-export", "An order export holds every order");
      await rule(dir, "real-db", "Tests run against a real database");
      await rule(dir, "one-log", "Use one log per service", false);
      await rule(dir, "json-log", "Each log line is JSON");
      const agent = allRoles(dir);
      const env = { ...home.env, ...agent.env };
      await buildPass(dir, env);
      const prompts = () => agent.launches().filter((l) => l.args.includes("--append-system-prompt")).map(appended);
      const first = prompts()[0] ?? "";
      expect(agent.launches()[0]?.args).not.toContain("--system-prompt");
      const at = (t: string) => first.indexOf(t);
      expect(at("# werk: how to work with the decision map")).toBe(0);
      expect(at("Tests run against a real database")).toBeGreaterThan(at("## Tag who decides"));
      expect(at("Each log line is JSON")).toBeGreaterThan(at("## Tag who decides"));
      expect(first).not.toContain("Use one log per service");
      const instructionPart = first.slice(0, at("## The decided build rules"));
      expect(instructionPart).not.toMatch(/#(map|agents|how|pipe|build|chat)-[a-z0-9-]+/);
      await ok(dir, "status", "one-log", "decided");
      await buildPass(dir, env);
      const next = prompts().at(-1) ?? "";
      for (const t of ["Tests run against a real database", "Use one log per service", "Each log line is JSON"]) expect(next).toContain(t);
    }),
  ));
