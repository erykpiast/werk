// Creates a map in a folder: the map folder, its ignore file and a log with the two top cards.
// See #v0-map-create. The serve verb calls it; no other verb does.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOG_FILE, MAP_FOLDER, type MapStore, openStore } from "./store";

/** Ignores every local file in the map folder except the log and this file. */
const IGNORE = `*\n!.gitignore\n!${LOG_FILE}\n`;

const ROOTS = [
  {
    id: "what",
    title: "The requirements say what the product does",
    why: "Every requirement sits under this card, so each one has a decided basis.",
  },
  {
    id: "how",
    title: "The build rules say how the product is built",
    why: "Every build rule sits under this card, so each one has a decided basis.",
  },
];

export async function createMap(folder: string): Promise<MapStore> {
  const dir = join(folder, MAP_FOLDER);
  if (existsSync(join(dir, LOG_FILE))) throw new Error(`a map already exists in ${folder}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".gitignore"), IGNORE);
  writeFileSync(join(dir, LOG_FILE), "");
  const store = await openStore(dir);
  store.write(ROOTS.map((root) => ({ type: "root_added", ...root })));
  return store;
}
