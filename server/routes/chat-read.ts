// The conversation read route: the shown messages and the settings. See #chat-log.
import type { Route } from "./route";

export const chatRead: Route = {
  path: "/api/chat",
  handle: (_req, ctx) => Response.json(ctx.live.chat.read()),
};
