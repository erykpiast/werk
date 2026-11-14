// Inner file of bb-03.6. Run only by that script. The third test fails on purpose.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { projectScope } from "../tests/support/fixture";

const project = projectScope();

test("component: render a button, check it, remove it", () => {
	const b = document.createElement("button");
	b.textContent = "Press";
	document.body.appendChild(b);
	expect(document.body.querySelector("button")?.textContent).toBe("Press");
	b.remove();
	expect(document.body.querySelector("button")).toBeNull();
});

test("server: runtime's own fetch reaches a local test server", async () => {
	const server = Bun.serve({ port: 0, fetch: () => new Response("pong") });
	try {
		const r = await fetch(`http://127.0.0.1:${server.port}/`);
		expect(await r.text()).toBe("pong");
	} finally {
		server.stop(true);
	}
});

test("third: fresh project, then fails on purpose", async () => {
	const { dir, logPath } = project();
	writeFileSync(process.env.BB_PATHFILE as string, dir);
	const git = Bun.spawnSync(["git", "rev-parse", "--git-dir"], { cwd: dir, stdout: "pipe" });
	expect(git.exitCode).toBe(0);
	expect(await Bun.file(logPath).exists()).toBe(false);
	throw new Error("ON PURPOSE");
});
