import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ok, scratch, withHome, type Home } from "./bind2-lib.ts";

/** A project folder that is a git repository with its own map and a ticket folder. */
export async function shop(root: string, name = "shop") {
  const dir = join(root, name);
  mkdirSync(join(dir, ".werk"), { recursive: true });
  Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
  Bun.spawnSync(["git", "-c", "user.email=a@b.c", "-c", "user.name=t", "commit", "--allow-empty", "-m", "init", "--quiet"], { cwd: dir });
  return dir;
}
/** A decided card under the build-rules root, or an open one. */
export async function rule(dir: string, id: string, title: string, decide: boolean) {
  await ok(dir, "add", id, "--title", title, "--parent", "how");
  if (!decide) return;
  await decideRule(dir, id);
}
export async function decideRule(dir: string, id: string) {
  await ok(dir, "accept", id, "--actor", "you");
  await ok(dir, "edit", id, "--who", "me");
  await ok(dir, "edit", id, "--no-basis", "a root rule");
  await ok(dir, "kill", id, "--form", "revisit");
  await ok(dir, "status", id, "decided");
}
export function ticketFile(dir: string, name = "t1.md") {
  const folder = join(dir, ".werk", "tickets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), "title: Export orders\ncites: order-export\nblocked_by: \nstories: 1\ntouches: server/export.ts\n\n## What to build\nAn order export.\n\n## Acceptance criteria\n- Every order is exported.\n\n## Checks\n- `make test`\n");
  return name.replace(/\.md$/, "");
}
export { scratch, withHome };
export type { Home };
