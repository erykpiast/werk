import { expect, test } from "bun:test";
import { allRoles, appended } from "./g-20-lib.ts";
import { addProject, chatSend, withHome, withMap, withServer, withTab } from "./g-lib.ts";

test("20.3 a project with no decided build rule gets no list, and a diagram agent gets no instructions", () =>
  withMap((dir) =>
    withHome(async (home) => {
      const agent = allRoles(dir);
      await withServer(dir, { ...home.env, ...agent.env }, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await chatSend(page, "hello");
          for (const end = Date.now() + 8000; agent.launches().length === 0 && Date.now() < end; ) await Bun.sleep(100);
        });
      });
      const chat = agent.launches().find((l) => l.role === "chat");
      expect(chat, "no chat agent started").toBeDefined();
      const text = appended(chat as { args: string[] });
      expect(text).toContain("how to work with the decision map");
      expect(text).not.toContain("decided build rules");
      // The product-diagram agent of the same project gets neither the instructions nor a list.
      const diagram = agent.launches().find((l) => l.role === "diagram");
      expect(diagram, "no product-diagram agent started").toBeDefined();
      const dtext = appended(diagram as { args: string[] });
      expect(dtext).not.toContain("how to work with the decision map");
      expect(dtext).not.toContain("decided build rules");
    }),
  ));
