import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { storiesReader } from "./ticket-stories";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "werk-stories-"));
  const folder = join(dir, "plans", "app", "tickets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "01-a.md"),
    "title: A\ncites: \nblocked_by: \nstories: 4, 7\ntouches: x\n",
  );
  writeFileSync(
    join(folder, "02-b.md"),
    "title: B\ncites: \nblocked_by: \nstories: \ntouches: x\n",
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("a ticket counts the stories its file lists, and one when it lists none or has no file", () => {
  const stories = storiesReader(dir);
  expect(stories("app/1")).toBe(2);
  expect(stories("app/2")).toBe(1);
  expect(stories("app/9")).toBe(1);
  expect(stories("nope")).toBe(1);
  expect(stories("app/x")).toBe(1);
});
