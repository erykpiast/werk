// Writes the chat log of one conversation and its stored session into a work copy of the base project.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, name, session, ...specs] = process.argv.slice(2) as [string, string, string, ...string[]];
const at = "2026-01-01T00:00:00Z";
const given = new Map<number, { kind: string; speaker: string; text: string }>();
for (const spec of specs) {
  const [pos, kind, speaker, ...text] = spec.split(":");
  given.set(Number(pos), { kind: kind as string, speaker: speaker as string, text: text.join(":") });
}
const last = Math.max(-1, ...given.keys());
const lines: string[] = [];
for (let n = 0; n <= last; n++) {
  const g = given.get(n) ?? { kind: "spoken", speaker: "person", text: `filler number ${n}` };
  lines.push(JSON.stringify({ speaker: g.speaker, at, session, kind: g.kind, text: g.text }));
}
const folder = join(dir, ".werk", "chat");
mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, `${name}.jsonl`), `${lines.join("\n")}\n`);
writeFileSync(join(folder, `${name}.session`), session);
