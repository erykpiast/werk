import { afterEach, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { postEdit } from "./post-edit-biome";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(source: string) {
  const dir = mkdtempSync(join(tmpdir(), "werk-hook-"));
  dirs.push(dir);
  cpSync(join(import.meta.dirname, "..", "biome.json"), join(dir, "biome.json"));
  const file = join(dir, "a.ts");
  writeFileSync(file, source);
  return { dir, file };
}

const hookInput = (file: string) => JSON.stringify({ tool_input: { file_path: file } });

describe("postEdit", () => {
  test("formats a badly indented file and returns nothing", async () => {
    const { dir, file } = project("function f() {\n        return 1;\n}\nf();\n");
    expect(await postEdit(hookInput(file), dir)).toBe("");
    expect(readFileSync(file, "utf8")).toBe("function f() {\n  return 1;\n}\nf();\n");
  });

  test("removes an unused import as a safe fix", async () => {
    const { dir, file } = project('import { join } from "node:path";\nconsole.log(1);\n');
    expect(await postEdit(hookInput(file), dir)).toBe("");
    expect(readFileSync(file, "utf8")).not.toContain("join");
  });

  test("returns the error that a safe fix cannot repair", async () => {
    const { dir, file } = project("debugger;\n");
    expect(await postEdit(hookInput(file), dir)).toContain("debugger");
  });

  test("ignores input that names no file", async () => {
    expect(await postEdit("not json", tmpdir())).toBe("");
    expect(await postEdit("{}", tmpdir())).toBe("");
  });
});
