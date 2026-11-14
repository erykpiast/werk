import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { createProject } from "../tests/support/fixture";
import { afterEach, beforeEach } from "bun:test";
import { removeProject, type Project } from "../tests/support/fixture";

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

test("third test has a project and fails on purpose", () => {
	writeFileSync(process.env.HELDOUT_DIR_FILE as string, project.dir);
	expect(project.logPath.endsWith("log.jsonl")).toBe(true);
	throw new Error("deliberate failure of the third test");
});
