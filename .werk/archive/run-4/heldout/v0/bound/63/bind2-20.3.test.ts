import { expect, test } from "bun:test";
import { addProject, chatSend, fakeAgent, withHome, withServer, withTab } from "./bind2-lib.ts";
import { rule, scratch, shop } from "./bind2-20-lib.ts";

const promptOf = (args: string[]) => args[args.indexOf("--append-system-prompt") + 1] ?? "";

test("20.3 a project with no decided build rule gets no list, and a diagram agent gets no instructions", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = await shop(root);
      await rule(dir, "open-rule", "Use one log per service", false);
      const reply = [[{ event: { type: "result" } }]];
      const agent = fakeAgent(root, { chat: { replies: reply }, diagram: { replies: reply } });
      await withServer(dir, { ...home.env, ...agent.env }, async (s) => {
        const address = await addProject(s.url, home, dir, "shop");
        await withTab(address, async (page) => {
          await chatSend(page, "hello");
          for (const end = Date.now() + 8000; !agent.launches().some((l) => l.role === "chat") && Date.now() < end; ) await Bun.sleep(100);
          const chat = agent.launches().find((l) => l.role === "chat");
          expect(chat, "a chat agent started").toBeDefined();
          const prompt = promptOf(chat?.args ?? []);
          expect(prompt).toContain("how to work with the decision map");
          expect(prompt).not.toContain("decided build rules");
          expect(prompt).not.toContain("Use one log per service");
          // The person starts a product-diagram agent in the same project.
          await page.getByText(/diagram/i).first().click({ timeout: 3000 });
          for (const end = Date.now() + 8000; !agent.launches().some((l) => l.role === "diagram") && Date.now() < end; ) await Bun.sleep(100);
          const diagram = agent.launches().find((l) => l.role === "diagram");
          expect(diagram, "a diagram agent started").toBeDefined();
          const dprompt = promptOf(diagram?.args ?? []);
          expect(dprompt).not.toContain("how to work with the decision map");
          expect(dprompt).not.toContain("build rules");
        });
      });
    }),
  ));
