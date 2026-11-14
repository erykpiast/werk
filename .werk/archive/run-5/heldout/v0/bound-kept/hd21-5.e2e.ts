import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { env, removeAll, repoCopy, tmp } from "./hd21-lib.ts";

test("21.5 make e2e refuses to start when the fake agent is not first", async () => {
	const app = repoCopy();
	const real = tmp("hd21-real-");
	try {
		mkdirSync(real, { recursive: true });
		writeFileSync(join(real, "claude"), "#!/bin/sh\necho real agent\n");
		chmodSync(join(real, "claude"), 0o755);
		const r = spawnSync("make", ["e2e"], { cwd: app, env: env({}, [real]), encoding: "utf8", timeout: 280000 });
		const out = `${r.stdout}${r.stderr}`;
		expect(r.status, `make e2e must fail:\n${out}`).not.toBe(0);
		expect(out, "says the fake agent must be first").toMatch(/fake agent[^\n]*first/i);
		expect(out, "no test server starts").not.toMatch(/listening on/);
		expect(out, "no test ran").not.toMatch(/\bpassed\b|Running \d+ test/);
	} finally {
		removeAll(app, real);
	}
});
