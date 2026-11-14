import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchAgent } from "./hd-lib-B";

test("an edit that leads outside the start folder fails the launch and writes nothing", () => {
	const parent = realpathSync(mkdtempSync(join(tmpdir(), "hd035-")));
	const proj = join(parent, "proj");
	const outside = join(parent, "outside");
	mkdirSync(proj);
	mkdirSync(outside);
	symlinkSync(outside, join(proj, "link"));
	const mk = (name: string, edits: { path: string; content: string }[]) => {
		const p = join(parent, name);
		writeFileSync(p, JSON.stringify({ roles: { builder: { replies: [[...edits.map((edit) => ({ edit })), { event: { type: "done" } }]] } } }));
		return p;
	};
	// Script one: a path that leads outside the project folder. Script two: a path through a link to a folder outside.
	const s1 = mk("s1.json", [
		{ path: "inside1.txt", content: "in" },
		{ path: "../escaped.txt", content: "out" },
	]);
	const s2 = mk("s2.json", [
		{ path: "inside2.txt", content: "in" },
		{ path: "link/new.txt", content: "out" },
	]);
	for (const s of [s1, s2]) {
		const run = launchAgent(proj, s, "builder");
		expect(run.code).not.toBe(0);
		expect(run.code).not.toBeNull();
	}
	expect(existsSync(join(parent, "escaped.txt"))).toBe(false);
	expect(readdirSync(outside)).toEqual([]);
	expect(existsSync(join(proj, "inside1.txt"))).toBe(false);
	expect(existsSync(join(proj, "inside2.txt"))).toBe(false);
	expect(readdirSync(proj)).toEqual(["link"]);
	expect(readdirSync(parent).sort()).toEqual(["outside", "proj", "s1.json", "s1.json.launches.jsonl", "s2.json", "s2.json.launches.jsonl"]);
});
