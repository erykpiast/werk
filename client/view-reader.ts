// Reads the open view, and lets only the newest read land. See #how-stack-in-page-nav.
import type { Place } from "./place";

export type Read = {
  status: "ok" | "missing";
  html: string;
};

export type ViewReader = {
  /** Starts a read of the place. An older read that ends later is dropped. */
  read: (place: Place) => Promise<void>;
};

export function makeViewReader(options: {
  load: (place: Place) => Promise<Read>;
  /** Called when the newest read lands. */
  land: (place: Place, read: Read) => void;
}): ViewReader {
  let newest = 0;
  return {
    async read(place) {
      const mine = ++newest;
      let result: Read;
      try {
        result = await options.load(place);
      } catch {
        // The server is away. The view stays as drawn, and the next connect reads again.
        return;
      }
      if (mine === newest) options.land(place, result);
    },
  };
}
