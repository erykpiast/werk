// Fails when a shipped subagent has no entry in the repository's subagent folder, its entry is a
// plain file, or its link points elsewhere. Runs at the end of the lint check. See #how-cc-subagents.
import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { type Entry, judgeLinks } from "./subagent-links-check";

const root = join(import.meta.dirname, "..");
const shippedDir = join(root, "server", "agent", "subagents");
const folder = join(root, ".claude", "agents");

const shipped: Record<string, string> = {};
for (const file of readdirSync(shippedDir).filter((f) => f.endsWith(".md"))) {
  shipped[file.slice(0, -3)] = realpathSync(join(shippedDir, file));
}

const entries: Record<string, Entry> = {};
for (const name of Object.keys(shipped)) {
  const path = join(folder, `${name}.md`);
  try {
    entries[name] = lstatSync(path).isSymbolicLink()
      ? { kind: "link", resolved: realpathSync(path) }
      : { kind: "file" };
  } catch {
    entries[name] = { kind: "missing" };
  }
}

const problems = judgeLinks(shipped, entries);
for (const problem of problems) console.error(problem);
process.exit(problems.length === 0 ? 0 : 1);
