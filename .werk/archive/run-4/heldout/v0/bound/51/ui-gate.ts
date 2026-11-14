import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");

/** Throws while the product has no server and no page to open; the renderer alone cannot show a page. */
export function requireUi(what: string): void {
  const entry = ["server/serve.ts", "server/main.ts", "client/main.ts", "client/main.tsx"].find((p) => existsSync(join(ROOT, p)));
  if (!entry) throw new Error(`no werk server or page: cannot reach ${what}`);
}
