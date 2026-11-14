import { chromium } from "@playwright/test";
import { check, finish, getJson, opener, readOpened, repo, runToEnd, serve, tmp } from "./bw-lib.ts";

const base = tmp();
const home = tmp("bw-home-");
const alpha = repo(base, "alpha");
const beta = repo(base, "beta");
const open = opener(tmp());
const env = { WERK_USER_DIR: home, WERK_OPEN: open.program };
const s = await serve(alpha, env);
try {
	const second = await runToEnd(beta, env, ["serve", "--port", "0"]);
	check(!second.timedOut && second.code === 0, `the second start exits 0: ${JSON.stringify(second)}`);
	check(!/serves on/.test(second.out), `the second start starts no second server: ${second.out}`);
	const list = await getJson(`${s.url}/projects`);
	const names = Array.isArray(list.body) ? (list.body as { name: string }[]).map((e) => e.name) : [];
	check(names.includes("alpha") && names.includes("beta"), `the project list shows alpha and beta: ${JSON.stringify(list.body)}`);
	await Bun.sleep(500);
	const opened = readOpened(open.log);
	check(opened.includes(`${s.url}/p/beta/`), `the recorded browser open is ${s.url}/p/beta/: ${opened.join(" | ")}`);
	// The project opens with an empty map that has the cards what and how.
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.goto(`${s.url}/p/beta/`);
		await page.getByText("what", { exact: false }).first().waitFor({ timeout: 5000 }).catch(() => {});
		const text = await page.locator("body").innerText();
		check(/\bwhat\b/i.test(text) && /\bhow\b/i.test(text), `the page of beta shows the cards what and how; it shows ${JSON.stringify(text)}`);
	} finally {
		await browser.close();
	}
} finally {
	await s.stop();
}
finish();
