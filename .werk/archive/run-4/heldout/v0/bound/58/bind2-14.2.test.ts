import { expect, test } from "bun:test";
import { addProject, card, fakeAgent, withHome, withMap, withServer, withTab, chatSend } from "./bind2-lib.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";
const fence = (tag: string) => `\`\`\`${tag}\n${CODE}\n\`\`\``;

test("14.2 code fences get colour by tag name, or stay plain", () =>
  withMap((dir) =>
    withHome(async (home) => {
      const body = ["ts", "TypeScript", "nosuchlang", ""].map(fence).join("\n\n");
      await card(dir, "fences", "Fence card", "--body", body);
      const agent = fakeAgent(dir, { chat: { replies: [[{ event: { type: "result" } }]] } });
      await withServer(dir, { ...home.env, ...agent.env }, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await page.getByText("Fence card").first().click({ timeout: 3000 });
          const pres = page.locator("main pre, article pre, .card pre, pre");
          await pres.first().waitFor({ timeout: 3000 });
          expect(await pres.count()).toBeGreaterThanOrEqual(4);
          const info = await pres.evaluateAll((els) =>
            els.slice(0, 4).map((pre) => {
              const code = pre.querySelector("code") ?? pre;
              const plain = getComputedStyle(code).color;
              const colours = new Set([...pre.querySelectorAll("span")].map((x) => getComputedStyle(x).color));
              const box = pre.closest("[class*=code]") ?? pre.parentElement;
              return { overflow: getComputedStyle(pre).overflowX, text: code.textContent ?? "", coloured: [...colours].some((c) => c !== plain), label: (box?.textContent ?? "").replace(code.textContent ?? "", "").trim() };
            }),
          );
          for (const b of info) {
            expect(["auto", "scroll"]).toContain(b.overflow);
            expect(b.text).toBe(CODE);
          }
          expect(info[0]?.coloured).toBe(true);
          expect(info[1]?.coloured).toBe(true);
          expect(info[2]?.coloured).toBe(false);
          expect(info[3]?.coloured).toBe(false);
          expect(info[0]?.label).toContain("ts");
          expect(info[1]?.label).toContain("TypeScript");
          expect(info[2]?.label).toContain("nosuchlang");
          expect(info[3]?.label).toBe("");
          // A chat message that opens a fence and never closes it still shows a code box.
          await chatSend(page, "```ts\nconst open = 1;");
          await page.locator("aside pre, [data-chat] pre, pre:has-text('const open')").first().waitFor({ timeout: 5000 });
        });
      });
    }),
  ));
