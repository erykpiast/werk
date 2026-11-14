// Three tests that run in one process. The outer check h03-6.check.ts runs this file with `bun test`.
import { afterEach, expect, test } from "bun:test";
import { cpSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render } from "../testing/render.ts";

afterEach(() => {});

test("component", async () => {
	const { createElement } = await import("react");
	const c = await render(createElement("button", null, "Press"));
	expect(c.querySelector("button")?.textContent).toBe("Press");
});

test("server", async () => {
	const server = createServer((_, res) => res.end("pong"));
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	try {
		const { port } = server.address() as { port: number };
		expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe("pong");
	} finally {
		server.close();
	}
});

test("third fails on purpose", () => {
	const dir = join(realpathSync(mkdtempSync(join(tmpdir(), "heldout036-"))), "project");
	cpSync(process.env.HELDOUT_BASE ?? "", dir, { recursive: true });
	writeFileSync(process.env.HELDOUT_REPORT ?? "", dir);
	throw new Error("third-test-own-error");
});
