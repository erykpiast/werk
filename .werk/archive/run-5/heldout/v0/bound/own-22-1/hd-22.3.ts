// 22.3: a message without the server token starts no turn.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { check, copyBase, fakeBin, finish, scriptFile, startServer, werkIn } from "./hd22-lib.ts";

const script = scriptFile({ roles: { chat: { replies: [[{ event: { type: "result", subtype: "success", session_id: "s1" } }]] } } });
const dir = copyBase();
werkIn(dir, "add", "checkout-retries", "--title", "Checkout retries", "--why", "Payments fail at times.", "--parent", "what", "--who", "me");
werkIn(dir, "accept", "checkout-retries", "--actor", "you");
const server = await startServer(dir, fakeBin, { WERK_FAKE_AGENT_SCRIPT: script });
const browser = await chromium.launch();
const logFile = join(dir, ".werk", "log.jsonl");
try {
	const page = await browser.newPage();
	await page.goto(`${server.url}/w/map/checkout-retries`);
	await page.getByText("Checkout retries").first().waitFor({ timeout: 20000 });
	const cardBefore = await (await fetch(`${server.url}/read/card/checkout-retries`)).text();
	const mapBefore = readFileSync(logFile, "utf8");
	const chatBefore = await (await fetch(`${server.url}/read/chat`)).text();
	// a page on another site sends the message with no token
	const other = await browser.newPage();
	await other.route("http://other-site.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<html><body>other</body></html>" }));
	await other.goto("http://other-site.test/");
	const sent = await other.evaluate(async (url) => {
		try {
			await fetch(`${url}/chat/send`, { method: "POST", mode: "no-cors", body: JSON.stringify({ text: "Make it three tries", turn: "t-evil" }) });
			return "sent";
		} catch (e) {
			return `blocked: ${e}`;
		}
	}, server.url);
	console.log(`cross-site fetch: ${sent}`);
	// the same message read back as a status code, with an Origin of another site
	const direct = await fetch(`${server.url}/chat/send`, {
		method: "POST",
		headers: { origin: "http://other-site.test", "content-type": "application/json" },
		body: JSON.stringify({ text: "Make it three tries", turn: "t-evil2" }),
	});
	check(direct.status === 403, `the server refuses the message: status ${direct.status}`);
	await Bun.sleep(1500); // a bounded look for a turn that would wrongly start
	const launched = existsSync(`${script}.launches.jsonl`) ? readFileSync(`${script}.launches.jsonl`, "utf8").trim() : "";
	check(launched === "", `no agent turn starts: record "${launched}"`);
	const chatAfter = await (await fetch(`${server.url}/read/chat`)).text();
	check(chatAfter === chatBefore && !chatAfter.includes("three tries"), `the conversation shows no new line: ${chatAfter}`);
	check(!existsSync(join(dir, ".werk", "chat-logs", "chat.jsonl")), "no chat log file was written");
	check((await fetch(`${server.url}/read/card/checkout-retries`).then((r) => r.text())) === cardBefore, "the card is unchanged");
	check(readFileSync(logFile, "utf8") === mapBefore, "the map log is unchanged");
	check(((await page.getByRole("region", { name: "Chat log" }).textContent()) ?? "").includes("three tries") === false, "the open page shows no new line");
} finally {
	await browser.close();
	await server.stop();
	rmSync(dir, { recursive: true, force: true });
}
finish();
