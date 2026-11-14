// Runs inside a test process started by 03.6.ts; skips otherwise.
import { afterEach, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectScope } from "../../../tests/support/fixture";

const out = process.env.HELDOUT_OUT;
const project = projectScope();

afterEach(() => {
	document.body.replaceChildren();
});

test.skipIf(!out)("heldout component", () => {
	const b = document.createElement("button");
	document.body.append(b);
	expect(document.body.querySelector("button")).not.toBeNull();
	b.remove();
	expect(document.body.querySelector("button")).toBeNull();
});

test.skipIf(!out)("heldout server", async () => {
	const server = Bun.serve({ port: 0, fetch: () => new Response("heldout-pong") });
	try {
		expect(Function.prototype.toString.call(fetch)).toContain("[native code]");
		const r = await fetch(`http://localhost:${server.port}/`);
		expect(await r.text()).toBe("heldout-pong");
	} finally {
		await server.stop(true);
	}
});

test.skipIf(!out)("heldout third fails on purpose", () => {
	const { dir, logPath } = project();
	writeFileSync(out as string, dir);
	expect(existsSync(join(dir, ".git"))).toBe(true);
	expect(existsSync(logPath)).toBe(false);
	throw new Error("heldout deliberate failure");
});
