import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("a test that fails still leaves no temporary project folder behind", () => {
  const work = mkdtempSync(join(tmpdir(), "werk-harness-check-"));
  try {
    const record = join(work, "dir.txt");
    const file = join(work, "failing.test.ts");
    writeFileSync(
      file,
      `import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { freshProject } from ${JSON.stringify(join(import.meta.dirname, "project"))};
const project = freshProject();
test("fails on purpose", () => {
  writeFileSync(${JSON.stringify(record)}, project.dir);
  expect(1).toBe(2);
});
`,
    );
    const run = Bun.spawnSync([process.execPath, "test", file], { cwd: work });
    expect(run.exitCode).not.toBe(0);
    const dir = readFileSync(record, "utf8");
    expect(dir).toContain("werk-project-");
    expect(existsSync(dir)).toBe(false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
