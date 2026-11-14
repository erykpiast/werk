// The browser checks of the UI principles. Each check runs in the page and returns one line per
// violation, naming the element. See #how-ui-text-fits and #how-ui-controls-whole.
import { expect, type Page } from "@playwright/test";

/** Elements whose content is wider or taller than their box, except boxes that truncate or scroll. */
export function textFitViolations(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const name = (el: Element) => {
      const part = el.getAttribute("data-part") ?? el.getAttribute("data-row");
      const text = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      return `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${part ? ` data-part=${part}` : ""}> "${text}"`;
    };
    const found: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      if (el instanceof SVGElement || !(el instanceof HTMLElement)) continue;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.display === "inline" || style.visibility === "hidden") {
        continue;
      }
      if (el.offsetWidth === 0 || el.closest("[aria-hidden='true']")) continue;
      const scrolls = ["auto", "scroll"];
      const sideways = el.scrollWidth > el.clientWidth + 1;
      const tall = el.scrollHeight > el.clientHeight + 1;
      if (sideways) {
        const truncates = style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap";
        if (truncates) {
          if (!el.getAttribute("title")) found.push(`${name(el)} truncates and has no title`);
        } else if (!scrolls.includes(style.overflowX)) {
          found.push(`${name(el)} content is wider than its box`);
        }
      }
      // A box that clamps its text to some lines ends it with an ellipsis, so its hidden lines are not a spill.
      const clamps = style.webkitLineClamp !== "none" && style.overflowY === "hidden";
      if (clamps && !el.closest("[title]"))
        found.push(`${name(el)} clamps its text and has no title`);
      if (tall && !clamps && !scrolls.includes(style.overflowY)) {
        found.push(`${name(el)} content is taller than its box`);
      }
    }
    return found;
  });
}

const CONTROL =
  "button, a[href], input, select, textarea, [role=button], [role=combobox], [role=tab], [role=link]";

/** Controls whose box leaves their pane, or whose centre another box covers. */
export function controlViolations(page: Page): Promise<string[]> {
  return page.evaluate((selector) => {
    const name = (el: Element) => {
      const label = el.getAttribute("aria-label") ?? el.getAttribute("data-part") ?? "";
      const text = (el.textContent ?? "").trim().slice(0, 30);
      return `<${el.tagName.toLowerCase()}${label ? ` ${label}` : ""}> "${text}"`;
    };
    const found: string[] = [];
    for (const el of Array.from(document.querySelectorAll(selector))) {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || style.visibility === "hidden") continue;
      if (el.closest("[aria-hidden='true']")) continue;
      // A control that a scroll area clips is whole once the person scrolls to it.
      let scroller = el.parentElement;
      while (scroller && !["auto", "scroll"].includes(getComputedStyle(scroller).overflowX)) {
        scroller = scroller.parentElement;
      }
      const clip = scroller?.getBoundingClientRect();
      if (
        clip &&
        (box.left < clip.left - 0.5 ||
          box.right > clip.right + 0.5 ||
          box.top < clip.top - 0.5 ||
          box.bottom > clip.bottom + 0.5)
      ) {
        continue;
      }
      const pane = el.closest("[data-pane]")?.getBoundingClientRect();
      if (pane && (box.left < pane.left - 0.5 || box.right > pane.right + 0.5)) {
        found.push(`${name(el)} leaves its pane`);
      }
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const top = document.elementFromPoint(x, y);
      if (!top || !(top === el || el.contains(top) || top.contains(el))) {
        found.push(`${name(el)} is covered by ${top ? name(top) : "nothing"}`);
      }
    }
    return found;
  }, CONTROL);
}

/** Both principle checks pass on the page as it is. */
export async function expectPrinciples(page: Page) {
  expect(await textFitViolations(page)).toEqual([]);
  expect(await controlViolations(page)).toEqual([]);
}

/** Drags the border between the panes by dx pixels. */
export async function dragBorder(page: Page, dx: number) {
  const box = await page.locator('[data-part="pane-handle"]').boundingBox();
  if (!box) throw new Error("no handle");
  const x = box.x + box.width / 2;
  const y = box.y + 200;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
}
