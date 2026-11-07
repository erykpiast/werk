// The event that records the state of one kill criterion, by its number. See #map-kill.
import { type EventType, registerEventType } from "../fold";

const STATES = ["monitored", "unmonitored", "fired"];

export const killStateSet: EventType = {
  type: "kill_state_set",
  check(map, event) {
    const { id, n, state, detail } = event;
    if (typeof id !== "string" || id === "") return "a state needs a card id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1) {
      return "a criterion number is a whole number from 1";
    }
    const count = node.kill?.length ?? 0;
    if (n > count) return `#${id} has ${count} kill criteria: there is no criterion ${n}`;
    if (typeof state !== "string" || !STATES.includes(state)) {
      return `a criterion state is one of ${STATES.join(", ")}`;
    }
    if (detail !== undefined && typeof detail !== "string") return "a detail is text";
    return undefined;
  },
  apply(map, event) {
    const criterion = map.nodes.get(event.id as string)?.kill?.[(event.n as number) - 1];
    if (!criterion) return;
    criterion.state = event.state as "monitored" | "unmonitored" | "fired";
    if (typeof event.detail === "string") criterion.detail = event.detail;
    else delete criterion.detail;
  },
};

registerEventType(killStateSet);
