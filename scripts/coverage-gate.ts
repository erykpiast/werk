// The pure logic of the per-file coverage gate. See #how-test-coverage and #how-test-own-coverage.

export const THRESHOLD = 90;

export type LineCounts = { found: number; hit: number };

export type FileResult = {
  file: string;
  ok: boolean;
  line: string;
};

/** The path of a pure file's own test file: same folder, same base name, `.test.ts`. */
export function ownTestPath(file: string): string {
  return `${file.replace(/\.[cm]?[jt]sx?$/, "")}.test.ts`;
}

/** The pure files named in the list: one path per line, blank lines and `#` comments ignored. */
export function parseList(text: string): string[] {
  const files = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
  return [...new Set(files)];
}

/** The line counts of one source file in an lcov report, or undefined when it has no entry. */
export function lcovCounts(lcov: string, file: string): LineCounts | undefined {
  for (const record of lcov.split("end_of_record")) {
    const lines = record.split("\n").map((line) => line.trim());
    const source = lines.find((line) => line.startsWith("SF:"))?.slice(3);
    if (source === undefined || !(source === file || source.endsWith(`/${file}`))) continue;
    const count = (key: string) => {
      const value = lines.find((line) => line.startsWith(`${key}:`))?.slice(key.length + 1);
      return value === undefined ? 0 : Number(value);
    };
    return { found: count("LF"), hit: count("LH") };
  }
  return undefined;
}

/** Judges one listed file. `counts` is undefined when the report has no entry for it. */
export function judge(
  file: string,
  testExists: boolean,
  counts: LineCounts | undefined,
): FileResult {
  if (!testExists) {
    return {
      file,
      ok: false,
      line: `FAIL ${file}  0%  missing own test file ${ownTestPath(file)}`,
    };
  }
  if (counts === undefined) {
    return { file, ok: false, line: `FAIL ${file}  0%  no entry in the coverage report` };
  }
  if (counts.found === 0) {
    return { file, ok: true, line: `ok   ${file}  no executable lines` };
  }
  const percent = (counts.hit / counts.found) * 100;
  const shown = `${Math.round(percent * 10) / 10}% (${counts.hit}/${counts.found} lines)`;
  return percent >= THRESHOLD
    ? { file, ok: true, line: `ok   ${file}  ${shown}` }
    : { file, ok: false, line: `FAIL ${file}  ${shown}  under ${THRESHOLD}%` };
}
