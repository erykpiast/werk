import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { projectScope } from "../tests/support/fixture";
import { launchIn, writeScript } from "./bb-B-lib.ts";

const project = projectScope();

test("03.5 an edit outside the start folder fails the launch and writes nothing", () => {
	const { dir } = project();
	const start = join(dir, "start");
	mkdirSync(start, { recursive: true });
	const outside = join(dir, "outside");
	mkdirSync(outside);
	symlinkSync(outside, join(start, "link"));

	const s1 = writeScript(dir, {
		roles: {
			builder: {
				replies: [[
					{ edit: { path: "inside1.txt", content: "in" } },
					{ edit: { path: "../escaped.txt", content: "out" } },
				]],
			},
		},
	});
	const r1 = launchIn(dir, s1, "builder");
	expect(r1.code).not.toBe(0);

	const dir2 = join(dir, "second");
	mkdirSync(dir2);
	// second script: same start folder name layout, link inside the project folder
	const start2 = join(dir2, "start");
	mkdirSync(start2);
	const outside2 = join(dir2, "outside");
	mkdirSync(outside2);
	symlinkSync(outside2, join(start2, "link"));
	const s2 = writeScript(dir2, {
		roles: {
			builder: {
				replies: [[
					{ edit: { path: "inside2.txt", content: "in" } },
					{ edit: { path: "link/new.txt", content: "x" } },
				]],
			},
		},
	});
	const r2 = launchIn(dir2, s2, "builder");
	expect(r2.code).not.toBe(0);

	expect(existsSync(join(dir, "escaped.txt"))).toBe(false);
	expect(readdirSync(outside)).toEqual([]);
	expect(readdirSync(outside2)).toEqual([]);
	expect(existsSync(join(start, "inside1.txt"))).toBe(false);
	expect(existsSync(join(start2, "inside2.txt"))).toBe(false);
});
