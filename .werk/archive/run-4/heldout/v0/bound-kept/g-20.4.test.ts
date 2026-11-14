import { expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { allRoles, appended, buildPass } from "./g-20-lib.ts";
import { addProject, chatSend, withAppCopy, withHome, withMap, withServer, withTab } from "./g-lib.ts";

test("20.4 in another project the test-scope subagent comes with the agent and nothing is written to the project", () =>
  withMap((shop) =>
    withHome(async (home) => {
      const agent = allRoles(shop);
      await buildPass(shop, { ...home.env, ...agent.env });
      const launch = agent.launches().find((l) => l.args.includes("--agents"));
      expect(launch, "the agent got no subagent definition").toBeDefined();
      const defs = JSON.parse(launch?.args[(launch?.args.indexOf("--agents") ?? 0) + 1] ?? "{}");
      expect(Object.keys(defs)).toContain("test-scope");
      expect(existsSync(join(shop, ".claude")) ? readdirSync(join(shop, ".claude")) : []).toEqual([]);
      // In werk's own checkout the instructions come one time only.
      await withAppCopy((own) =>
        withServer(own, { ...home.env, ...agent.env }, async (s) => {
          Bun.spawnSync(["git", "init", "--quiet"], { cwd: own });
          const address = await addProject(s.url, home, own, "own");
          await withTab(address, async (page) => {
            await chatSend(page, "hello");
            for (const end = Date.now() + 8000; agent.launches().filter((l) => l.role === "chat").length === 0 && Date.now() < end; ) await Bun.sleep(100);
          });
          const chat = agent.launches().filter((l) => l.role === "chat").at(-1);
          expect(chat, "no chat agent started").toBeDefined();
          expect(appended(chat as { args: string[] })).not.toContain("how to work with the decision map");
        }),
      );
    }),
  ));
