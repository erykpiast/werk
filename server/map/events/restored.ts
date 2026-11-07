// The event that undoes one removal exactly. See #map-restore.
import { type EventType, registerEventType } from "../fold";
import { applyRestore, checkRestore } from "../removal";

export const restored: EventType = {
  type: "restored",
  allowsOut: true,
  check(map, event) {
    const { id } = event;
    if (typeof id !== "string" || id === "") return "a restore needs the id of a removal";
    return checkRestore(map, id);
  },
  apply(map, event) {
    applyRestore(map, event.id as string);
  },
};

registerEventType(restored);
