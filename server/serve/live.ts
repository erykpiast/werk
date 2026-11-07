// What the server holds across a hot reload: the token and the live channel, with the log watcher
// that feeds it. See #proj-serve-trust and #map-views-read.
import { join } from "node:path";
import { LOG_FILE } from "../map/store";
import { type Channel, makeChannel } from "./channel";
import { watchLog } from "./log-watcher";
import { makeToken } from "./trust";

export type Live = { token: string; channel: Channel; close: () => void };

/** The event kind that tells a page the log grew. It carries no data. */
export const MAP_CHANGED = "map-changed";

/** Makes the token and the channel, and starts to watch the log before any connection. */
export function startLive(mapDir: string): Live {
  const channel = makeChannel();
  const watcher = watchLog(join(mapDir, LOG_FILE), () => channel.send(MAP_CHANGED));
  return {
    token: makeToken(),
    channel,
    close() {
      watcher.close();
      channel.close();
    },
  };
}
