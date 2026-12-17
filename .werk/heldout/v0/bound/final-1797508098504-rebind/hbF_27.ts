// v0/27 steps: the rollup in `werk show`, the header strip and the card page, in a browser on a copy of the base project.
import { check, run, T } from "./hbF_serve.ts";

const scenario = process.argv[2] as string;
await run(async ({ url, page }) => {
  if (scenario === "27.4") {
    await page.goto(`${url}/map/pricing`);
    await page.locator('[data-hero="pricing"]').waitFor({ timeout: T });
    const strip = page.locator('[data-counts="header"]');
    await strip.waitFor({ timeout: T });
    const kids = await strip.locator("> span").evaluateAll((els) => els.map((e) => ({ key: e.getAttribute("data-count"), text: (e.textContent ?? "").trim(), title: e.getAttribute("title") ?? "" })));
    check(JSON.stringify(kids.map((k) => [k.key, k.text])) === JSON.stringify([["cards", "4"], ["open", "1"], ["decided", "3"]]), `header strip: ${JSON.stringify(kids)}`);
    check(kids.every((k) => k.title.length > 0), `every number has a hover title: ${JSON.stringify(kids)}`);
    // The strip is on the left of header row 2: left of the search box.
    const sb = await strip.boundingBox();
    const search = await page.getByRole("combobox", { name: "Search the map" }).boundingBox();
    check(sb && search && sb.x < search.x, `strip is left of the search box: ${JSON.stringify([sb, search])}`);
    check((await strip.locator('[data-count="open"] span').count()) === 1 && (await strip.locator('[data-count="decided"] span').count()) === 1, "open and decided have a dot");
    // The card page: bar and labelled line under the body.
    const panel = page.locator('[data-section="rollup"]');
    await panel.waitFor({ timeout: T });
    const widths = await panel.locator("[data-bar] > [data-part]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-part"), (e as HTMLElement).style.width]));
    check(JSON.stringify(widths) === JSON.stringify([["decided", "75%"], ["open", "25%"]]), `bar widths: ${JSON.stringify(widths)}`);
    const line = (await panel.locator('[data-line="rollup"]').innerText()).replace(/\s+/g, " ");
    check(line.includes("this card and everything below it"), `scope label: ${line}`);
    for (const part of ["4 cards", "1 open", "3 decided"]) check(line.includes(part), `line has ${part}: ${line}`);
    check(!/ 0 /.test(line) && !line.includes("stale") && !line.includes("postponed"), `no zero counts: ${line}`);
    // A card with no children shows no counts and no bar.
    await page.goto(`${url}/map/tiers`);
    await page.locator('[data-hero="tiers"]').waitFor({ timeout: T });
    check((await page.locator('[data-counts="header"]').count()) === 0, "a leaf has no header counts");
    check((await page.locator('[data-section="rollup"]').count()) === 0, "a leaf has no bar");
  } else if (scenario === "27.5") {
    await page.goto(`${url}/map/root`);
    const panel = page.locator('[data-section="rollup"]');
    await panel.waitFor({ timeout: T });
    const line = (await panel.locator('[data-line="rollup"]').innerText()).replace(/\s+/g, " ");
    check(/\b1 stale\b/.test(line), `1 stale: ${line}`);
    check(/\b1 postponed\b/.test(line), `1 postponed: ${line}`);
    const part = panel.locator('[data-bar] [data-part="postponed"]');
    check((await part.count()) === 1, "the bar has a postponed part");
    const style = await part.evaluate((el) => ({ cls: el.className, width: (el as HTMLElement).style.width, image: getComputedStyle(el).backgroundImage }));
    check(/stripes/.test(style.cls) && style.image !== "none", `postponed part is hatched: ${JSON.stringify(style)}`);
    check(Number.parseFloat(style.width) === 25, `postponed width is a quarter: ${style.width}`);
    const strip = page.locator('[data-counts="header"]');
    await strip.waitFor({ timeout: T });
    const stale = strip.locator('[data-count="stale"]');
    const post = strip.locator('[data-count="postponed"]');
    check((await stale.innerText()).trim() === "1" && (await post.innerText()).trim() === "1", "header strip shows 1 and 1");
    check((await stale.locator("span").getAttribute("class"))?.includes("border-status-stale") === true, "stale ring");
    check((await post.locator("span").getAttribute("class"))?.includes("border-dashed") === true, "postponed ring (dashed)");
  }
});
