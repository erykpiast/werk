// Helper of 03.6: three tests in one process. The third fails on purpose.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { createProject, type Project, removeProject } from "../../tests/support/fixture";

let project: Project;
beforeEach(() => {
	project = createProject();
});
afterEach(() => removeProject(project));

test("component renders a button", () => {
	const b = document.createElement("button");
	b.textContent = "Press";
	document.body.append(b);
	expect(document.body.querySelector("button")?.textContent).toBe("Press");
	b.remove();
	expect(document.body.querySelector("button")).toBeNull();
});

test("server reaches a local server with the runtime fetch", async () => {
	const server = Bun.serve({ port: 0, fetch: () => new Response("pong") });
	try {
		const res = await fetch(`http://localhost:${server.port}/`);
		expect(await res.text()).toBe("pong");
		console.log("SERVER-TEST-REACHED");
	} finally {
		server.stop(true);
	}
});

test("third test has a fresh project and fails on purpose", async () => {
	const { existsSync, readFileSync } = await import("node:fs");
	writeFileSync(process.env.T2A_DIR_FILE as string, project.dir);
	expect(existsSync(`${project.dir}/.git`)).toBe(true);
	expect(existsSync(project.logPath)).toBe(false);
	void readFileSync;
	throw new Error("deliberate failure of the third test");
});
