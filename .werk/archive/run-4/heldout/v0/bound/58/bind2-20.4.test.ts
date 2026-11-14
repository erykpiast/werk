import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { addProject, chatSend, CHECKOUT, fakeAgent, MAIN, sh, withHome, withServer, withTab } from "./bind2-lib.ts";
import { scratch, shop, ticketFile } from "./bind2-20-lib.ts";

const promptOf = (args: string[]) => args[args.indexOf("--append-system-prompt") + 1] ?? "";

test("20.4 in another project the test-scope subagent comes with the agent and nothing is written to the project", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = await shop(root);
      const id = ticketFile(dir);
      const reply = [[{ event: { type: "result" } }]];
      const agent = fakeAgent(root, { builder: { replies: reply }, chat: { replies: reply } });
      const folder = join(dir, ".claude/agents");
      const r = await sh(dir, MAIN, ["build", id], { ...home.env, ...agent.env });
      expect(r.code, `${r.out}${r.err}`).toBe(0);
      const pass = agent.launches().find((l) => l.role === "builder");
      const defs = JSON.parse(pass?.args[(pass?.args.indexOf("--agents") ?? -2) + 1] ?? "{}");
      expect(Object.keys(defs)).toContain("test-scope");
      expect(() => readdirSync(folder)).toThrow(); // the Shop subagent folder is still empty (it does not exist)
      // In werk's own checkout the instructions come one time only, from the checkout's own file.
      await withServer(CHECKOUT, { ...home.env, ...agent.env }, async (s) => {
        const address = await addProject(s.url, home, CHECKOUT, "werk");
        await withTab(address, async (page) => {
          await chatSend(page, "hello");
          for (const end = Date.now() + 8000; !agent.launches().some((l) => l.role === "chat") && Date.now() < end; ) await Bun.sleep(100);
          const chat = agent.launches().find((l) => l.role === "chat");
          expect(chat, "a chat agent started in the checkout").toBeDefined();
          expect(promptOf(chat?.args ?? "".split(""))).not.toContain("how to work with the decision map");
        });
      });
    }),
  ));
