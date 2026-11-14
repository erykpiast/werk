// 22.2: after a server restart the conversation continues.
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { check, copyBase, fakeBin, finish, scriptFile, startServer } from "./hd22-lib.ts";

const reply = (text: string) => [
	{ event: { type: "system", subtype: "init", session_id: "s1" } },
	{ event: { type: "stream_event", session_id: "s1", event: { type: "message_start", message: { id: `m-${text}` } } } },
	{ event: { type: "stream_event", session_id: "s1", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } } },
	{ event: { type: "assistant", message: { id: `m-${text}`, content: [{ type: "text", text }] } } },
	{ event: { type: "result", subtype: "success", is_error: false, duration_ms: 1000, total_cost_usd: 0.01, session_id: "s1" } },
];
const script = scriptFile({ roles: { chat: { replies: [reply("FIRSTREPLY"), reply("SECONDREPLY")] } } });
const dir = copyBase();
const env = { WERK_FAKE_AGENT_SCRIPT: script };
const browser = await chromium.launch();
let server = await startServer(dir, fakeBin, env);
try {
	let page = await browser.newPage();
	await page.goto(`${server.url}/w/map`);
	let box = page.getByRole("textbox", { name: "Message" });
	await box.fill("Hello");
	await box.press("Enter");
	let chat = page.getByRole("region", { name: "Chat log" });
	await chat.getByText("FIRSTREPLY").waitFor({ timeout: 20000 });
	await page.getByRole("status", { name: "Turn state" }).getByText(/^done/).waitFor({ timeout: 20000 });
	await page.close();
	// the server restarts
	await server.stop();
	server = await startServer(dir, fakeBin, env);
	page = await browser.newPage();
	await page.goto(`${server.url}/w/map`);
	chat = page.getByRole("region", { name: "Chat log" });
	box = page.getByRole("textbox", { name: "Message" });
	await box.fill("Continue");
	await box.press("Enter");
	await chat.getByText("SECONDREPLY").waitFor({ timeout: 20000 }).catch(() => {});
	const texts = (await chat.locator("[data-block]").allTextContents()).map((t) => t.trim());
	check(texts.join("|") === "Hello|FIRSTREPLY|Continue|SECONDREPLY", `the pane shows earlier messages and the new reply in order: ${texts.join("|")}`);
	const launches = readFileSync(`${script}.launches.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => r.kind === "launch");
	check(launches.length === 2, `the agent launched twice: ${launches.length}`);
	const args: string[] = launches[1]?.args ?? [];
	check(args.includes("--resume") && args[args.indexOf("--resume") + 1] === "s1", `the second launch resumes the same session: ${JSON.stringify(args.slice(0, 14))}`);
	const log = readFileSync(join(dir, ".werk", "chat-logs", "chat.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
	check(log.map((l) => l.text).join("|") === "Hello|FIRSTREPLY|Continue|SECONDREPLY", `the stored conversation holds all four lines: ${log.map((l) => l.text).join("|")}`);
	check(new Set(log.map((l) => l.session)).size === 1, "all lines belong to one session");
} finally {
	await browser.close();
	await server.stop();
	rmSync(dir, { recursive: true, force: true });
}
finish();
