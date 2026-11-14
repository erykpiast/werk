// The addresses of the views that are built. See #ui-routes and #how-stack-view-with-route.
// The map view is the home and one card per address; the board view has one address.

/** The fixed prefix of every view address. */
export const VIEW_PREFIX = "/map";

/** The address of the board view. */
export const BOARD_PATH = "/board";

/** The address of the home, or of the card with the given id. The id is URL-encoded. */
export function viewPath(id?: string): string {
  return id === undefined ? VIEW_PREFIX : `${VIEW_PREFIX}/${encodeURIComponent(id)}`;
}

/** The card id of a view address, "" for the home, or undefined when it is not a view address. */
export function cardOfPath(pathname: string): string | undefined {
  if (pathname === VIEW_PREFIX) return "";
  if (!pathname.startsWith(`${VIEW_PREFIX}/`)) return undefined;
  const encoded = pathname.slice(VIEW_PREFIX.length + 1);
  if (encoded === "" || encoded.includes("/")) return undefined;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}

/** The address of one ticket's full view, under the board address. The id is URL-encoded. */
export function ticketPath(id: string): string {
  return `${BOARD_PATH}/${encodeURIComponent(id)}`;
}

/**
 * The ticket id of a ticket view address, or undefined when it is not one. A ticket id is always
 * a subtree and a number, so it holds a slash; a name without one is no ticket, and it stays free
 * for the files that the dev server hands out under the same prefix.
 */
export function ticketOfPath(pathname: string): string | undefined {
  if (!pathname.startsWith(`${BOARD_PATH}/`)) return undefined;
  const encoded = pathname.slice(BOARD_PATH.length + 1);
  if (encoded === "" || encoded.includes("/")) return undefined;
  try {
    const id = decodeURIComponent(encoded);
    return id.includes("/") ? id : undefined;
  } catch {
    return undefined;
  }
}

/** True for the addresses the server answers with the app: the bare address and the map views. */
export function isViewAddress(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === BOARD_PATH ||
    ticketOfPath(pathname) !== undefined ||
    cardOfPath(pathname) !== undefined
  );
}
