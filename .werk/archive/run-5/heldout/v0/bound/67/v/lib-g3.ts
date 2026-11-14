import { type Proj, run, werk } from "./lib.ts";
export * from "./lib.ts";

/** Adds a card (a ghost), with title, why and body. */
export function ghost(p: Proj, id: string, parent?: string, extra: string[] = []) {
	run(p, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", `Body of ${id}`, ...(parent ? ["--parent", parent] : []), ...extra]);
}
/** Adds a card and accepts it as the person. */
export function real(p: Proj, id: string, parent?: string, extra: string[] = []) {
	ghost(p, id, parent, extra);
	run(p, ["accept", id, "--actor", "you"]);
}
export const show = (p: Proj, id: string) => werk(p, ["show", id]);
export const first = (s: string) => s.split("\n")[0] ?? "";
