import { expect, test } from "bun:test";
import { addProject, card, chatSend, DONE, fakeAgent, withHome, withMap, withServer, withTab } from "./g-lib.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";
const fence = (tag: string) => `\`\`\`${tag}\n${CODE}\n\`\`\``;

test("14.2 code fences get colour by tag name, or stay plain", () =>
  withMap((dir) =>
    withHome(async (home) => {
      await card(dir, "fences", "Fence card", "--body", ["ts", "TypeScript", "nosuchlang", ""].map(fence).join("\n\n"));
      const agent = fakeAgent(dir, { chat: { replies: [DONE] } });
      await withServer(dir, { ...home.env, ...agent.env }, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await page.getByText("Fence card").first().click({ timeout: 3000 });
          const pres = page.locator("pre");
          await pres.first().waitFor({ timeout: 3000 });
          expect(await pres.count()).toBeGreaterThanOrEqual(4);
          const info = await pres.evaluateAll((els) =>
            els.slice(0, 4).map((pre) => {
              const code = pre.querySelector("code") ?? pre;
              const plain = getComputedStyle(code).color;
              const spans = [...pre.querySelectorAll("span")].map((x) => getComputedStyle(x).color);
              const box = pre.parentElement;
              return { overflow: getComputedStyle(pre).overflowX, text: code.textContent ?? "", coloured: spans.some((c) => c !== plain), label: (box?.textContent ?? "").replace(code.textContent ?? "", "").trim() };
            }),
          );
          for (const b of info) {
            expect(["auto", "scroll"]).toContain(b.overflow);
            expect(b.text).toBe(CODE);
          }
          expect(info.map((b) => b.coloured)).toEqual([true, true, false, false]);
          expect(info[0]?.label).toContain("ts");
          expect(info[1]?.label).toContain("TypeScript");
          expect(info[2]?.label).toContain("nosuchlang");
          expect(info[3]?.label).toBe("");
          // A chat message that opens a fence and never closes it still shows a code box.
          await chatSend(page, "```ts\nconst open = 1;");
          await page.locator("pre:has-text('const open')").first().waitFor({ timeout: 5000 });
        });
      });
    }),
  ));
