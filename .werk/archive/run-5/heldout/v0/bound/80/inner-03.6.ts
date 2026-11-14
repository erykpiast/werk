import { afterEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { projectScope } from "../tests/support/fixture";

const project = projectScope();
afterEach(() => {
	document.body.replaceChildren();
});

test("component", () => {
	const b = document.createElement("button");
	document.body.append(b);
	expect(document.body.querySelector("button")).not.toBeNull();
	b.remove();
});

test("server", async () => {
	const s = Bun.serve({ port: 0, fetch: () => new Response("pong") });
	try {
		expect(await (await fetch(`http://localhost:${s.port}/`)).text()).toBe("pong");
	} finally {
		await s.stop(true);
	}
});

test("third fails on purpose", () => {
	const p = project();
	writeFileSync(process.env.HELDOUT_OUT as string, p.dir);
	expect(existsSync(`${p.dir}/.git`)).toBe(true);
	expect(existsSync(p.logPath)).toBe(false);
	throw new Error("on purpose 03.6");
});
