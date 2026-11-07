// The titles of a new map's two top cards, built from the folder name. See #map-root-titles.

/** The folder name goes in as written: spaces, dots and capitals stay. */
export function rootTitles(folder: string): { what: string; how: string } {
  return { what: `What ${folder} does`, how: `How ${folder} is built` };
}
