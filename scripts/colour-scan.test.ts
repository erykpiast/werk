import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "werk-colour-"));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function scan(...folders: string[]) {
  const run = Bun.spawnSync(
    [process.execPath, join(import.meta.dirname, "colour-scan.ts"), ...folders],
    {
      cwd: dir,
    },
  );
  return { code: run.exitCode, out: run.stdout.toString().trim().split("\n").filter(Boolean) };
}

test("the scan names a hex value, an rgb call and a palette class, and ignores the theme file", () => {
  const src = join(dir, "src");
  mkdirSync(join(src, "nested"), { recursive: true });
  writeFileSync(join(src, "a.css"), "a {\n  color: #ff0000;\n}\n");
  writeFileSync(join(src, "nested", "b.ts"), "const x = 1;\nconst c = 'rgb(1 2 3)';\n");
  writeFileSync(join(src, "c.tsx"), 'export const c = <p className="bg-neutral-100" />;\n');
  writeFileSync(join(src, "theme.css"), ":root { --a: #ff0000; --b: rgb(1 2 3); }\n");
  writeFileSync(join(src, "a.test.ts"), "const t = '#ff0000';\n");
  const result = scan("src");
  expect(result.code).toBe(1);
  expect(result.out).toEqual([
    `${join("src", "a.css")}:2  #ff0000`,
    `${join("src", "c.tsx")}:1  bg-neutral-100`,
    `${join("src", "nested", "b.ts")}:2  rgb(`,
  ]);
});

test("the scan exits zero on a folder with no colour value", () => {
  const src = join(dir, "clean");
  mkdirSync(src);
  writeFileSync(join(src, "a.tsx"), 'export const a = <p className="bg-surface" />;\n');
  expect(scan(src)).toEqual({ code: 0, out: [] });
});

test("the scan reads a folder that is given as an absolute path, and prints it as given", () => {
  const src = join(dir, "abs");
  mkdirSync(src);
  writeFileSync(join(src, "a.css"), "a { color: #fff }\n");
  expect(scan(src).out).toEqual([`${join(src, "a.css")}:1  #fff`]);
});
