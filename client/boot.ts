// Starts the client: the project name and the first place, found before the first draw.
// See #ui-tabs: a reload finds the stored place first and never draws the home and then jumps.
import type { HeaderIndex } from "./header-index";
import { type Place, pathOf, readPathOf, startPlace, storageKey } from "./place";
import type { Read } from "./view-reader";

export function projectName(doc: Pick<Document, "querySelector">): string {
  return doc.querySelector('meta[name="werk-project"]')?.getAttribute("content") ?? "";
}

/** The first place. A stored place at the bare address replaces the address in place. */
export function bootPlace(
  win: Pick<Window, "location" | "history">,
  storage: Pick<Storage, "getItem">,
  project: string,
): { place: Place; restored: boolean } {
  const start = startPlace(win.location.pathname, storage.getItem(storageKey(project)));
  if (win.location.pathname !== pathOf(start.place)) {
    win.history.replaceState(null, "", pathOf(start.place));
  }
  return start;
}

/** Reads the HTML of a place. A card the map does not hold answers 404 with the not-found page. */
export async function loadPlace(place: Place, get: typeof fetch = fetch): Promise<Read> {
  const res = await get(readPathOf(place), { headers: { accept: "text/html" } });
  if (res.status !== 200 && res.status !== 404) throw new Error(`the read failed: ${res.status}`);
  return { status: res.status === 200 ? "ok" : "missing", html: await res.text() };
}

/** Reads the header index. It changes nothing, so it carries no token. See #ui-header-index. */
export async function loadIndex(get: typeof fetch = fetch): Promise<HeaderIndex> {
  const res = await get("/api/index", { headers: { accept: "application/json" } });
  if (res.status !== 200) throw new Error(`the index read failed: ${res.status}`);
  return (await res.json()) as HeaderIndex;
}
