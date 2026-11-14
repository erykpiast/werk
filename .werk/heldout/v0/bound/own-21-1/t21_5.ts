import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { Project, check, sleep } from "./chat_lib";
const p = new Project();
const q = new Project();
try {
  mkdirSync(`${p.dir}/.werk/chat`, { recursive: true });
  writeFileSync(`${p.dir}/.werk/chat/chat.session`, "stale-id\n");
  p.flag("resume-fails");
  await p.start();
  check((await p.send({ text: "Carry on", card: "what", turn: "t1" })).status === 200, "send refused");
  await p.until("turn end", () => p.turnEnded("t1"));
  const l = p.launches();
  check(l.length === 2, `launches: ${l.length}`);
  check(l[0].includes("--resume") && l[0][l[0].indexOf("--resume") + 1] === "stale-id", "first launch did not resume stale-id");
  check(!l[1].includes("--resume"), `second launch resumes: ${JSON.stringify(l[1])}`);
  const stored = existsSync(`${p.dir}/.werk/chat/chat.session`) ? readFileSync(`${p.dir}/.werk/chat/chat.session`, "utf8").trim() : "";
  check(stored !== "stale-id", "stale session id is still stored");
  const sent = p.userTexts().filter((t) => t.text.includes("Carry on"));
  check(sent.length === 1 && sent[0].launch === 2, `Carry on was sent ${JSON.stringify(sent.map((s) => s.launch))}, want once to launch 2`);
  const read = await p.read();
  const replies = read.messages.filter((m: any) => m.speaker === "agent" && m.kind === "spoken");
  const mine = read.messages.filter((m: any) => m.speaker === "person" && m.kind === "spoken");
  check(replies.length === 1 && mine.length === 1, `person sees ${replies.length} replies and ${mine.length} messages`);
  check(p.chatEvents().filter((e) => e.kind === "chat-turn-end").length === 1, "more than one turn end");

  // a send without the token
  await q.start();
  const before = q.mapLog();
  const r = await q.send({ text: "Sneaky", card: "what", turn: "x1" }, null);
  check(r.status === 403, `send without token gave ${r.status}`);
  const bad = await q.send({ text: "Sneaky", card: "what", turn: "x1" }, "wrong");
  check(bad.status === 403, `send with wrong token gave ${bad.status}`);
  // a turn name that is not short and plain
  const odd = await q.send({ text: "Hello", card: "what", turn: "no good/turn name!" });
  check(odd.status === 400, `odd turn name gave ${odd.status}`);
  const long = await q.send({ text: "Hello", card: "what", turn: "a".repeat(80) });
  check(long.status === 400, `long turn name gave ${long.status}`);
  await sleep(500);
  check(q.launches().length === 0, "an agent started");
  check(q.mapLog() === before, "the map changed");
  check(q.chatLog().length === 0, "the chat log changed");
  check(q.chatEvents().length === 0, "a chat event was sent");
  console.log("PASS 21.5");
} finally {
  await p.cleanup();
  await q.cleanup();
}
