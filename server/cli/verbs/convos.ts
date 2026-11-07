// Prints the conversation with its session, turn count and last activity. See #agents-cli-convos.
import { readStored } from "../../chat/chat-log";
import { CHAT_NAME, chatPaths } from "../../chat/chat-store";
import { register } from "../registry";

register({
  verb: "convos",
  summary: "Print the conversation: name, session, turns and last activity",
  run(_call, io, ctx) {
    const lines = readStored(chatPaths(ctx.map.dir, CHAT_NAME));
    const sessions = lines.map((line) => line.session).filter((s) => s !== undefined && s !== "");
    const turns = lines.filter((l) => l.kind === "spoken" && l.speaker === "person").length;
    const last = lines
      .map((line) => line.at)
      .filter((at) => at !== undefined)
      .at(-1);
    io.out(`${CHAT_NAME}  session ${sessions.at(-1) ?? "-"}  turns ${turns}  last ${last ?? "-"}`);
    return 0;
  },
});
