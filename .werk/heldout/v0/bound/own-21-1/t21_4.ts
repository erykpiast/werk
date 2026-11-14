import { Project, check } from "./chat_lib";
const p = new Project();
try {
  p.addRetryCard();
  p.flag("use-tool");
  await p.start();
  check((await p.send({ text: "Make it three tries", card: "retry", turn: "t1" })).status === 200, "send refused");
  await p.until("turn end", () => p.turnEnded("t1"));
  const read = await p.read();
  const spoken = read.messages.filter((m: any) => m.kind === "spoken").map((m: any) => `${m.speaker}:${m.text}`);
  check(spoken.includes("person:Make it three tries"), `read lacks the person message: ${JSON.stringify(spoken)}`);
  check(spoken.includes("agent:Tok1 tok2"), `read lacks the agent reply: ${JSON.stringify(spoken)}`);
  const log = p.chatLog();
  const kinds = log.map((l) => `${l.speaker}/${l.kind}`);
  const want = ["person/tooling", "person/spoken", "agent/spoken", "agent/tool call", "agent/tool result"];
  for (const w of want) check(kinds.includes(w), `chat log lacks ${w}: ${kinds}`);
  check(log.every((l) => want.includes(`${l.speaker}/${l.kind}`) || l.kind === "spoken"), `chat log has an unexpected line: ${kinds}`);
  check(log.every((l) => l.session === "sess-1"), `a line lacks the session id: ${JSON.stringify(log.map((l) => l.session))}`);
  check(!log.some((l) => l.text === "Tok1 " || l.text === "tok2"), "a streamed token is in the log");
  check(!log.some((l) => /turn-start|turn-end|status|thinking/.test(l.kind)), "a status or turn line is in the log");
  check(log.length === 6, `chat log has ${log.length} lines, want 6: ${kinds}`);
  const raw = require("node:fs").readFileSync(`${p.dir}/.werk/chat/chat.jsonl`, "utf8");
  check(!/"turn-start"|"turn-end"|"chat-status"/.test(raw), "raw log has a live event");
  // restart: resumes the stored session
  await p.stop();
  await p.start();
  check((await p.send({ text: "Again", card: "retry", turn: "t2" })).status === 200, "send after restart refused");
  await p.until("turn t2 end", () => p.turnEnded("t2"));
  const l = p.launches();
  check(l.length === 2, `launches: ${l.length}`);
  const at = l[1].indexOf("--resume");
  check(at >= 0 && l[1][at + 1] === "sess-1", `second launch does not resume sess-1: ${JSON.stringify(l[1])}`);
  // restart with the new flag
  await p.stop();
  await p.start(["--new"]);
  check((await p.send({ text: "Fresh start", card: "retry", turn: "t3" })).status === 200, "send after --new refused");
  await p.until("turn t3 end", () => p.turnEnded("t3"));
  const l2 = p.launches();
  check(l2.length === 3, `launches: ${l2.length}`);
  check(!l2[2].includes("--resume"), `third launch resumes a session: ${JSON.stringify(l2[2])}`);
  console.log("PASS 21.4");
} finally {
  await p.cleanup();
}
