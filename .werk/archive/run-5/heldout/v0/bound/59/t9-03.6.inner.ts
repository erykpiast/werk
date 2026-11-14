// Run by t9-03.6.ts: three tests in one process; the third fails on purpose.
import { afterEach, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectScope } from "../tests/support/fixture";

const project = projectScope();
afterEach(() => document.body.replaceChildren());

test("component test", () => {
	const button = document.createElement("button");
	button.textContent = "Press";
	document.body.append(button);
	expect(document.body.querySelector("button")?.textContent).toBe("Press");
	button.remove();
	expect(document.body.querySelector("button")).toBeNull();
});

test("server test", async () => {
	const server = Bun.serve({ port: 0, fetch: () => new Response("pong") });
	try {
		const reply = await fetch(`http://localhost:${server.port}/`);
		expect(await reply.text()).toBe("pong");
		console.log("T9-SERVER-REACHED");
	} finally {
		await server.stop(true);
	}
});

test("third test fails on purpose", () => {
	const { dir } = project();
	expect(existsSync(join(dir, ".git"))).toBe(true);
	expect(existsSync(join(dir, ".werk", "log.jsonl"))).toBe(false);
	writeFileSync(process.env.T9_DIR_FILE as string, dir);
	throw new Error("t9 deliberate failure");
});
