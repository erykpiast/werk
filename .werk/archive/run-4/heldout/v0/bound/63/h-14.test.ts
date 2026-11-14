import { expect, test } from "bun:test";
import { renderMarkdown } from "../server/render-markdown.ts";
import { addProject, chatPane, inBrowser, realCard, werk, withServe } from "./h-lib.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

test("14.2 code fences get colour by tag name, or stay plain", () =>
  withServe({}, async (run) => {
    const tags = ["ts", "TypeScript", "nosuchlang", ""];
    const body = tags.map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n");
    // The renderer: the same markup that a page must show.
    const root = document.createElement("div");
    root.innerHTML = renderMarkdown(body);
    const boxes = [...root.querySelectorAll(".code-box")];
    expect(boxes.length).toBe(4);
    boxes.forEach((box, i) => {
      expect(box.querySelector("pre")?.getAttribute("style") ?? "").toContain("overflow-x:auto");
      expect(box.querySelector("code")?.textContent).toBe(CODE);
      expect(box.querySelectorAll("[class^=tok-]").length > 0).toBe(i < 2);
      expect(box.querySelector(".code-tag")?.textContent ?? "").toBe(tags[i] as string);
    });
    // The person opens the card in the browser.
    await realCard(run.dir, "code-card", "Code card", "--body", body);
    await addProject(run);
    await inBrowser(async (page) => {
      await page.goto(run.url);
      await page.getByText("Code card").first().click();
      const shown = page.locator(".code-box");
      await shown.first().waitFor();
      expect(await shown.count()).toBe(4);
      for (let i = 0; i < 4; i++) {
        const box = shown.nth(i);
        expect(await box.locator("pre").evaluate((e) => getComputedStyle(e).overflowX)).toBe("auto");
        expect(await box.locator("code").evaluate((e) => (e as HTMLElement).textContent)).toBe(CODE);
        expect((await box.locator("[class^=tok-]").count()) > 0).toBe(i < 2);
      }
    });
    expect(chatPane(await (await fetch(run.url)).text()), "the page has no chat to send an unclosed fence to").toBe(true);
  }));

test("14.3 card ids link only when the map can open the card", () =>
  withServe({}, async (run) => {
    const refs = { known: new Set(["ui-render", "what"]), href: (id: string) => `#${id}` };
    const body = "See ui-render, #what, what, and map-remove.";
    const root = document.createElement("div");
    root.innerHTML = renderMarkdown(body, refs);
    const links = [...root.querySelectorAll("a")];
    expect(links.map((a) => a.textContent)).toEqual(["#ui-render", "#what"]);
    for (const a of links) expect(a.querySelector("code")).not.toBeNull();
    expect(root.textContent).toBe("See #ui-render, #what, what, and map-remove.");
    // The card "map-remove" is not in the map: it is removed or never was.
    await realCard(run.dir, "ui-render", "Render text");
    await realCard(run.dir, "ref-card", "Ref card", "--body", body);
    await addProject(run);
    await inBrowser(async (page) => {
      await page.goto(run.url);
      await page.getByText("Ref card").first().click();
      const link = page.locator('a[href="#ui-render"]');
      await link.first().waitFor();
      expect(await link.first().locator("code").count()).toBe(1);
      expect(await page.getByText("map-remove").locator("a").count()).toBe(0);
      await link.first().click();
      await page.getByText("Render text").first().waitFor();
    });
    void werk;
  }));

test("14.5 a tile shows references as text, and chat shows links", () =>
  withServe({}, async (run) => {
    const refs = { known: new Set(["ui-render", "ui-reflink"]), href: (id: string) => `#${id}` };
    const tile = document.createElement("div");
    tile.innerHTML = renderMarkdown("Link **ids** like ui-render");
    expect(tile.querySelector("strong")?.textContent).toBe("ids");
    expect(tile.querySelector("a")).toBeNull();
    const chat = document.createElement("div");
    chat.innerHTML = renderMarkdown("Check ui-render.", refs);
    expect(chat.querySelector("a")?.textContent).toBe("#ui-render");
    expect(chat.querySelector("a")?.getAttribute("href")).toBe("#ui-render");
    await realCard(run.dir, "ui-render", "Render text");
    await realCard(run.dir, "ui-reflink", "Link **ids** like ui-render");
    await addProject(run);
    await inBrowser(async (page) => {
      await page.goto(run.url);
      const bold = page.locator("strong", { hasText: "ids" });
      await bold.first().waitFor();
      const tileBox = page.locator("*", { has: bold.first() }).last();
      expect(await tileBox.locator("a").count()).toBe(0);
    });
    expect(chatPane(await (await fetch(run.url)).text()), "the page has no chat pane").toBe(true);
  }));
