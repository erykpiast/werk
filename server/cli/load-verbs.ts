// Loads every verb module of a folder; each module registers itself on load.
import { existsSync } from "node:fs";
import { join } from "node:path";

export const VERBS_DIR = join(import.meta.dirname, "verbs");

export async function loadVerbs(dir: string = VERBS_DIR): Promise<void> {
  if (!existsSync(dir)) return;
  const files = [...new Bun.Glob("*.ts").scanSync(dir)]
    .filter((file) => !file.endsWith(".test.ts"))
    .sort();
  for (const file of files) await import(join(dir, file));
}
