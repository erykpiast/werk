// Runs each listed pure file's own test file alone with coverage and judges the file.
// The logic lives in coverage-gate.ts; this file only runs processes and reads files.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { judge, lcovCounts, ownTestPath, parseList } from "./coverage-gate";

const root = join(import.meta.dirname, "..");
const files = parseList(readFileSync(join(root, "pure-files.txt"), "utf8"));
const results = [];

for (const file of files) {
  const test = ownTestPath(file);
  if (!existsSync(join(root, test))) {
    results.push(judge(file, false, undefined));
    continue;
  }
  const dir = mkdtempSync(join(tmpdir(), "werk-cov-"));
  try {
    const run = Bun.spawnSync(
      [
        "bun",
        "test",
        "--parallel=4",
        "--timeout=15000",
        "--coverage",
        "--coverage-reporter=lcov",
        `--coverage-dir=${dir}`,
        `./${test}`,
      ],
      { cwd: root, stdout: "pipe", stderr: "pipe" },
    );
    if (run.exitCode !== 0) {
      process.stdout.write(run.stdout);
      process.stderr.write(run.stderr);
      results.push({ file, ok: false, line: `FAIL ${file}  its own test ${test} fails` });
      continue;
    }
    const lcov = readFileSync(join(dir, "lcov.info"), "utf8");
    results.push(judge(file, true, lcovCounts(lcov, file)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const result of results) console.log(result.line);
process.exit(results.every((result) => result.ok) ? 0 : 1);
