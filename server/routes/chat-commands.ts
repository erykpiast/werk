// The command list read: the names the agent gave at its start. It changes nothing and starts
// nothing, so it carries no token. See #chat-command-source.
import type { Route } from "./route";

export const chatCommands: Route = {
  path: "/api/chat/commands",
  handle: (_req, ctx) =>
    Response.json(
      { commands: ctx.live.chat.commands() },
      { headers: { "cache-control": "no-store" } },
    ),
};
