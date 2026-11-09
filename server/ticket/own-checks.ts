// The own checks of one ticket: each reads that ticket's file and nothing else.
// See #plan-ticket-checks and #plan-ticket-shape.
import type { Failure } from "./failure";
import { HEADER_KEYS, type HeaderKey, listOf, numbersOf, SECTIONS, type Ticket } from "./parse";

export const MAX_LENGTH = 4000;

const CODE_EXTENSIONS =
  "ts|tsx|js|jsx|mjs|cjs|json|md|py|go|rs|css|html|yml|yaml|sh|toml|lock|txt|sql|rb|java|kt|swift";
const EXTENSION = new RegExp(`\\.(${CODE_EXTENSIONS})$`, "i");

/** The first token of a line that reads as a file path, or undefined. */
export function findPath(line: string): string | undefined {
  for (const raw of line.split(/[\s`"'()<>[\],;]+/)) {
    const token = raw.replace(/[.:]+$/, "");
    if (token.length < 2 || /^https?:/i.test(token)) continue;
    // A leading marker, or a trailing slash, makes a folder or file path.
    if (/^(\.{1,2}|~)?\/[\w.@-]/.test(token) || /^\.\.?\/|^~\//.test(token)) return token;
    if (/^[\w.@-]+(\/[\w.@-]+)*\/$/.test(token)) return token;
    // A name that ends in a code extension, alone or after folders.
    if (/^[\w.@-]+(\/[\w.@-]+)*$/.test(token) && EXTENSION.test(token)) return token;
  }
  return undefined;
}

/** Whether a module name reads as a path: a slash, a backslash, a leading dot or tilde, or a file extension. */
export function readsAsPath(name: string): boolean {
  return /[\\/]/.test(name) || /^[.~]/.test(name) || EXTENSION.test(name);
}

type Located = { field: string; text: string };

/** Every line of the ticket with the field it belongs to. */
function located(t: Ticket): Located[] {
  const lines: Located[] = [];
  let field = "header";
  let seenSection = false;
  for (const line of t.text.split("\n")) {
    const heading = /^##\s+(.*?)\s*$/.exec(line);
    if (heading) {
      seenSection = true;
      field = heading[1] ?? "";
      continue;
    }
    if (!seenSection) {
      const key = /^([a-z_]+):/.exec(line)?.[1];
      field = key ?? "header";
    }
    lines.push({ field, text: line });
  }
  return lines;
}

const nonBlank = (lines: string[] | undefined) => (lines ?? []).filter((l) => l.trim() !== "");

export function ownChecks(t: Ticket): Failure[] {
  const out: Failure[] = [];
  const fail = (check: string, field: string, detail: string) =>
    out.push({ ticket: t.name, check, field, detail });

  if ((t.header.title ?? "") === "") fail("title", "title", "the ticket has no title");

  for (const key of HEADER_KEYS) {
    if (t.header[key] === undefined) fail("header", key, `the ${key} line is missing`);
  }
  for (const key of ["blocked_by", "stories"] as const) {
    if (t.header[key] !== undefined && numbersOf(t.header[key]) === undefined) {
      fail("header", key, `${key} holds numbers separated by commas`);
    }
  }
  if (t.header.touches !== undefined && listOf(t.header.touches).length === 0) {
    fail("header", "touches", "touches names at least one module");
  }
  const present = t.headerOrder;
  const expected = HEADER_KEYS.filter((k) => present.includes(k));
  const outOfOrder = present.find((k, i) => k !== expected[i]);
  if (outOfOrder) {
    fail(
      "header",
      outOfOrder as HeaderKey,
      `the header lines go in the order ${HEADER_KEYS.join(", ")}`,
    );
  }

  for (const section of SECTIONS) {
    if (t.sections[section] === undefined)
      fail("sections", section, `the ${section} section is missing`);
  }
  const sectionsPresent = t.sectionOrder;
  const expectedSections = SECTIONS.filter((s) => sectionsPresent.includes(s));
  const badSection = sectionsPresent.find((s, i) => s !== expectedSections[i]);
  if (badSection) {
    fail("sections", badSection, `the sections go in the order ${SECTIONS.join(", ")}`);
  }

  if (t.text.length > MAX_LENGTH) {
    fail("length", "file", `${t.text.length} characters, at most ${MAX_LENGTH}`);
  }

  const what = t.sections["What to build"];
  if (what !== undefined && nonBlank(what).length === 0) {
    fail("what-to-build", "What to build", "the section has no text");
  }

  const criteria = t.sections["Acceptance criteria"];
  if (criteria !== undefined && !criteria.some((l) => /^\s*[-*]\s+(\[[ xX]\]\s+)?\S/.test(l))) {
    fail("criteria", "Acceptance criteria", "the section has no acceptance criterion");
  }

  const reported = new Set<string>();
  for (const { field, text } of located(t)) {
    const path = findPath(text);
    if (path !== undefined && !reported.has(field)) {
      reported.add(field);
      fail("no-paths", field, `names a file path: ${path}`);
    }
  }

  for (const line of nonBlank(t.sections.Checks)) {
    if (!/^\s*[-*]\s+`?make [A-Za-z0-9_.-]+`?\s*$/.test(line)) {
      fail("checks-make", "Checks", `a check is a make target, not "${line.trim()}"`);
    }
  }

  for (const module of listOf(t.header.touches)) {
    if (readsAsPath(module)) fail("touches-names", "touches", `"${module}" reads as a path`);
  }
  return out;
}
