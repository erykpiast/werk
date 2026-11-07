// Creates a map in a folder: the map folder, its ignore file and a log with the two top cards.
// See #v0-map-create. The serve verb calls it; no other verb does.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { rootTitles } from "./root-titles";
import { LOG_FILE, MAP_FOLDER, type MapStore, openStore } from "./store";

/** Ignores every local file in the map folder except the log and this file. */
const IGNORE = `*\n!.gitignore\n!${LOG_FILE}\n`;

/** The two top cards, titled after the folder that holds the map. */
function roots(folder: string) {
  const titles = rootTitles(basename(resolve(folder)));
  return [
    {
      id: "what",
      title: titles.what,
      why: "Every requirement sits under this card, so each one has a decided basis.",
    },
    {
      id: "how",
      title: titles.how,
      why: "Every build rule sits under this card, so each one has a decided basis.",
    },
  ];
}

export async function createMap(folder: string): Promise<MapStore> {
  const dir = join(folder, MAP_FOLDER);
  if (existsSync(join(dir, LOG_FILE))) throw new Error(`a map already exists in ${folder}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".gitignore"), IGNORE);
  writeFileSync(join(dir, LOG_FILE), "");
  const store = await openStore(dir);
  store.write(roots(folder).map((root) => ({ type: "root_added", ...root })));
  return store;
}
