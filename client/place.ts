// The place the browser shows: the home, or one card. See #ui-routes, #ui-home and #ui-tabs.
import { cardOfPath, viewPath } from "../server/view/address";

export type Place = { kind: "home" } | { kind: "card"; id: string };

export const HOME: Place = { kind: "home" };

/** The address of a place. */
export function pathOf(place: Place): string {
  return place.kind === "home" ? viewPath() : viewPath(place.id);
}

/** The place of a view address, "bare" for the bare address, or undefined for any other address. */
export function placeOf(pathname: string): Place | "bare" | undefined {
  if (pathname === "/") return "bare";
  const id = cardOfPath(pathname);
  if (id === undefined) return undefined;
  return id === "" ? HOME : { kind: "card", id };
}

/** The address the client reads to draw a place. */
export function readPathOf(place: Place): string {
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
