import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addGrant, readGrant } from "./allow-store";
import { chatPaths } from "./chat-store";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "werk-allow-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("a missing or broken file counts as no choices", () => {
  const paths = chatPaths(dir, "chat");
  expect(readGrant(paths, "chat")).toEqual({ rules: [], dirs: [] });
  mkdirSync(paths.folder, { recursive: true });
  writeFileSync(paths.allow, "not json");
  expect(readGrant(paths, "chat")).toEqual({ rules: [], dirs: [] });
  addGrant(paths, "chat", { rules: ["Read"], dirs: [] });
  expect(readGrant(paths, "chat")).toEqual({ rules: ["Read"], dirs: [] });
});

test("each rule is stored once, in the entry of its own conversation", () => {
  const paths = chatPaths(dir, "chat");
  addGrant(paths, "chat", { rules: ["Bash(ls:*)"], dirs: ["/a"] });
  addGrant(paths, "chat", { rules: ["Bash(ls:*)", "Read"], dirs: ["/a"] });
  addGrant(paths, "other", { rules: ["Edit"], dirs: [] });
  expect(readGrant(paths, "chat")).toEqual({ rules: ["Bash(ls:*)", "Read"], dirs: ["/a"] });
  expect(readGrant(paths, "other")).toEqual({ rules: ["Edit"], dirs: [] });
});
