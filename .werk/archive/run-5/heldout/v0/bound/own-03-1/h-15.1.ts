import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { check, finish, getJson, opener, repo, runToEnd, serve, serveEnv, tmp } from "./bind-lib.ts";

const base = tmp();
const home = tmp("werk-home-");
const alpha = repo(base, "alpha");
const beta = repo(base, "beta");
const open = opener(tmp());
const env = serveEnv(home, { WERK_OPEN: open.program });
const s = await serve(alpha, env);
try {
	const second = await runToEnd(beta, env, ["serve", "--port", "0"], 30000);
	check(!second.timedOut && second.code === 0, `the second start exits 0 without staying: ${JSON.stringify(second)}`);
	check(!/serves on/.test(second.out), `the second start starts no server: ${second.out}`);
	const list = await getJson(`${s.url}/projects`);
	const names = (list.body as { name: string }[]).map((e) => e.name);
	check(names.includes("alpha") && names.includes("beta"), `the project list shows alpha and beta: ${JSON.stringify(list.body)}`);
	await Bun.sleep(300);
	const opened = (await Bun.file(open.log).exists() ? readFileSync(open.log, "utf8") : "").trim().split("\n");
	check(opened.includes(`${s.url}/p/beta/`), `the recorded browser open is ${s.url}/p/beta/: ${opened.join(" | ")}`);
	// The project opens with an empty map that has the cards `what` and `how`.
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.goto(`${s.url}/p/beta/`);
		const body = page.locator("body");
		await body.getByText(/\bwhat\b/i).first().waitFor({ timeout: 5000 }).catch(() => {});
		const text = await body.innerText();
		check(/\bwhat\b/i.test(text) && /\bhow\b/i.test(text), `the page of beta shows the cards what and how; it shows: ${JSON.stringify(text)}`);
	} finally {
		await browser.close();
	}
} finally {
	await s.stop();
}
finish();
