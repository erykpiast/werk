// The place the browser shows: the home, one card, or the board. See #ui-routes, #ui-home and #ui-tabs.
import { BOARD_PATH, cardOfPath, ticketOfPath, ticketPath, viewPath } from "../server/view/address";

export type Place =
  | { kind: "home" }
  | { kind: "card"; id: string }
  | { kind: "board" }
  | { kind: "ticket"; id: string };

export const HOME: Place = { kind: "home" };
export const BOARD: Place = { kind: "board" };

/** The address of a place. */
export function pathOf(place: Place): string {
  if (place.kind === "board") return BOARD_PATH;
  if (place.kind === "ticket") return ticketPath(place.id);
  return place.kind === "home" ? viewPath() : viewPath(place.id);
}

/** The place of a view address, "bare" for the bare address, or undefined for any other address. */
export function placeOf(pathname: string): Place | "bare" | undefined {
  if (pathname === "/") return "bare";
  if (pathname === BOARD_PATH) return BOARD;
  const ticket = ticketOfPath(pathname);
  if (ticket !== undefined) return { kind: "ticket", id: ticket };
  const id = cardOfPath(pathname);
  if (id === undefined) return undefined;
  return id === "" ? HOME : { kind: "card", id };
}

/** The address of the board read, which answers JSON and not HTML. */
export const BOARD_READ_PATH = "/api/board";

/** The address the client reads to draw a place. */
export function readPathOf(place: Place): string {
  if (place.kind === "board") return BOARD_READ_PATH;
  if (place.kind === "ticket") return `/api/ticket/${encodeURIComponent(place.id)}`;
  return place.kind === "home" ? "/api/home" : `/api/card/${encodeURIComponent(place.id)}`;
}

/** The storage key of a project's last place. The project name keeps projects apart. */
export function storageKey(project: string): string {
  return `werk.place:${project}`;
}

/** Where the browser starts: the address names a place, or the bare address reads the stored one. */
export function startPlace(
  pathname: string,
  stored: string | null,
): { place: Place; restored: boolean } {
  const named = placeOf(pathname);
  if (named === "bare") {
    return stored
      ? { place: { kind: "card", id: stored }, restored: true }
      : { place: HOME, restored: false };
  }
  return { place: named ?? HOME, restored: false };
}

export type ClickInfo = {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
};

/** A plain click opens the place inside the page. A modifier key acts as the browser would. */
export function isPlainClick(click: ClickInfo): boolean {
  return (
    click.button === 0 &&
    !click.defaultPrevented &&
    !click.metaKey &&
    !click.ctrlKey &&
    !click.shiftKey &&
    !click.altKey
  );
}

export function samePlace(a: Place, b: Place): boolean {
  return pathOf(a) === pathOf(b);
}

const PLAN_HASH = "#plan-";

/** The address of the board with one subtree's plan card picked. See #ui-board-plan. */
export const planPath = (subtree: string) =>
  `${BOARD_PATH}${PLAN_HASH}${encodeURIComponent(subtree)}`;

const PLAN_DRAWER_HASH = "#open-plan-";

/** The address of the board with one subtree's plan drawer open. See #ui-board-plan. */
export const planDrawerPath = (subtree: string) =>
  `${BOARD_PATH}${PLAN_DRAWER_HASH}${encodeURIComponent(subtree)}`;

/** The subtree whose plan drawer an address hash opens, or undefined. */
export function planDrawerOfHash(hash: string): string | undefined {
  if (!hash.startsWith(PLAN_DRAWER_HASH) || hash.length === PLAN_DRAWER_HASH.length) {
    return undefined;
  }
  try {
    return decodeURIComponent(hash.slice(PLAN_DRAWER_HASH.length));
  } catch {
    return undefined;
  }
}

/** The subtree whose plan card an address hash picks, or undefined. */
export function planOfHash(hash: string): string | undefined {
  if (!hash.startsWith(PLAN_HASH) || hash.length === PLAN_HASH.length) return undefined;
  try {
    return decodeURIComponent(hash.slice(PLAN_HASH.length));
  } catch {
    return undefined;
  }
}
