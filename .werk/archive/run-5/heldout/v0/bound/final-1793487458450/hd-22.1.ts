// 22.1: a streamed reply renders as Markdown, shows the agent state, and is kept across a reload.
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { check, copyBase, finish, gatedBin, startServer, temp } from "./hd22-lib.ts";

const dir = copyBase();
const gate = join(temp("hd22-gate-"), "gate");
const server = await startServer(dir, gatedBin, { HD22_GATE: gate });
const browser = await chromium.launch();
try {
	const page = await browser.newPage();
	await page.goto(`${server.url}/w/map`);
	const box = page.getByRole("textbox", { name: "Message" });
	await box.fill("Hello");
	await box.press("Enter");
	const chat = page.getByRole("region", { name: "Chat log" });
	const header = page.getByRole("status", { name: "Turn state" });
	// while the turn runs
	await chat.getByText("Big title").first().waitFor({ timeout: 20000 }).catch(() => {});
	const running = (await header.textContent()) ?? "";
	check(/^writing · \d+s · \d+ tokens$/.test(running), `header while running shows state, seconds, tokens: "${running}"`);
	check((await header.locator("[data-pulse]").getAttribute("data-pulse")) === "on", "header shows the pulse");
	const live = (await chat.textContent()) ?? "";
	check(live.includes("Big title") && live.includes("bold") && live.includes("const x = 1;"), `reply text appears while the turn runs: ${live.slice(0, 120)}`);
	check(existsSync(gate) === false, "the turn still runs (gate closed)");
	// the turn ends
	writeFileSync(gate, "go");
	await header.getByText(/^done in/).waitFor({ timeout: 20000 }).catch(() => {});
	const verify = async (label: string) => {
		const h = await chat.getByRole("heading", { name: "Big title" }).count();
		check(h === 1, `${label}: the heading shows as a heading (${h})`);
		const strong = await chat.locator("strong", { hasText: "bold" }).count();
		check(strong === 1, `${label}: the bold word shows bold (${strong})`);
		const code = await chat.locator(".code-box pre code", { hasText: "const x = 1;" }).count();
		check(code === 1, `${label}: the code shows in a box (${code})`);
	};
	await verify("after the turn");
	const done = (await header.textContent()) ?? "";
	check(/^done in 1\.5s · \$0\.02 · \d+ tokens$/.test(done), `header shows duration and cost: "${done}"`);
	// reload
	await page.reload();
	await chat.getByText("Hello").first().waitFor({ timeout: 20000 }).catch(() => {});
	check((await chat.locator('[data-block="person"]').allTextContents()).join("|") === "Hello", "after reload the pane shows Hello");
	await verify("after reload");
} finally {
	await browser.close();
	await server.stop();
	rmSync(dir, { recursive: true, force: true });
}
finish();
