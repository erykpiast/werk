// What the server holds across a hot reload: the token and the live channel, with the log watcher
// that feeds it, and the chat conversation. See #proj-serve-trust, #map-views-read and #chat.
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { BOARD_FILE } from "../board/store";
import { type Chat, type ChatOptions, makeChat } from "../chat/chat";
import { LOG_FILE } from "../map/store";
import { recoverDeadBuilds } from "../pipeline/dead-builds";
import { runTicketWatch } from "../ticket/watch";
import { type Channel, makeChannel } from "./channel";
import { builtClient, type Client } from "./client";
import { watchLog } from "./log-watcher";
import { makeToken } from "./trust";

export type Live = {
  token: string;
  channel: Channel;
  chat: Chat;
  client: Client;
  close: () => void;
};

/** The serve flags that reach the chat agent. */
export type ChatFlags = Pick<ChatOptions, "allow" | "fresh" | "env">;

/** The event kind that tells a page the log grew. It carries no data. */
export const MAP_CHANGED = "map-changed";
/** The event kind that tells a page the board log grew. It carries no data. */
export const BOARD_CHANGED = "board-changed";

/** Makes the token, the channel and the chat, and starts to watch the log before any connection. */
export function startLive(
  mapDir: string,
  flags: ChatFlags = {},
  makeClient: (channel: Channel) => Client = () => builtClient(),
): Live {
  const channel = makeChannel();
  // The watch runs at once and on each growth, one run at a time, so it sees every writer of the log.
  let watching = runTicketWatch(mapDir);
  const watcher = watchLog(join(mapDir, LOG_FILE), () => {
    watching = watching.then(() => runTicketWatch(mapDir));
    channel.send(MAP_CHANGED);
  });
  // The board log may not exist yet, and a watch needs a file.
  const boardPath = join(mapDir, BOARD_FILE);
  appendFileSync(boardPath, "");
  const boardWatcher = watchLog(boardPath, () => channel.send(BOARD_CHANGED));
  // A build that died while no server watched is found at start. See #build-died.
  void recoverDeadBuilds(mapDir).catch((error) =>
    console.error(`dead build recovery failed: ${error instanceof Error ? error.message : error}`),
  );
  const client = makeClient(channel);
  const chat = makeChat({ mapDir, send: channel.send, ...flags });
  return {
    token: makeToken(),
    channel,
    chat,
    client,
    close() {
      client.close();
      chat.close();
      watcher.close();
      boardWatcher.close();
      channel.close();
    },
  };
}
