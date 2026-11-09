// The fingerprint of a red pass: the code tree and the ids of what was red. See #build-failure-record.
// Pure: two passes with the same key are copies of each other.

export type Fingerprint = { tree: string; red: string[] };

/** One id per red check, test and judge line, sorted, with no duplicates. */
export function redIds(parts: {
  checks?: string[];
  tests?: string[];
  gradeLines?: string[];
  findings?: string[];
}): string[] {
  const ids = [
    ...(parts.checks ?? []).map((id) => `check:${id}`),
    ...(parts.tests ?? []).map((id) => `test:${id}`),
    ...(parts.gradeLines ?? []).map((id) => `grade:${id}`),
    ...(parts.findings ?? []).map((id) => `review:${id}`),
  ];
  return [...new Set(ids)].sort();
}

/** The names of the red tests in the output of Bun's test runner: its "(fail)" lines. */
export function redTestsOf(output: string): string[] {
  const names: string[] = [];
  for (const line of output.split("\n")) {
    const match = /^\s*\(fail\)\s+(.+?)(?:\s+\[[\d.]+ ?m?s\])?\s*$/.exec(line);
    if (match?.[1]) names.push(match[1]);
  }
  return names;
}

export function fingerprintKey(fingerprint: Fingerprint): string {
  return `${fingerprint.tree}\n${[...new Set(fingerprint.red)].sort().join("\n")}`;
}
