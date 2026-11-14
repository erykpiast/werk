import { Project, check } from "./chat_lib";
const p = new Project();
try {
  await p.start();
  check((await p.send({ text: "Summarise the open cards", turn: "a" })).status === 200, "send A refused");
  await p.until("reply A streaming", () => p.chatEvents().some((e) => e.kind === "chat-token" && e.json.turn === "a"));
  check((await p.send({ text: "Also list the ghosts", turn: "b" })).status === 200, "send B refused");
  const mark = p.events.length;
  p.flag("release");
  await p.until("turn b end", () => p.turnEnded("b"));
  const ev = p.chatEvents();
  const after = p.events.slice(mark).filter((e) => e.kind.startsWith("chat-"));
  check(after.some((e) => e.kind === "chat-token" && e.json.turn === "a"), "no remaining part of reply A after B was sent");
  const endA = ev.findIndex((e) => e.kind === "chat-turn-end" && e.json.turn === "a");
  const startB = ev.findIndex((e) => e.kind === "chat-turn-start" && e.json.turn === "b");
  check(endA >= 0 && startB > endA, `turn b starts (${startB}) before turn a ends (${endA})`);
  check(!ev.slice(0, endA).some((e) => e.json.turn === "b"), "an event names turn b before turn a ended");
  check(!ev.slice(endA + 1).some((e) => e.json.turn === "a"), "an event names turn a after its end");
  const textA = ev.filter((e) => e.kind === "chat-block" && e.json.turn === "a");
  check(textA.length === 1, "reply A must be one block under turn a");
  // a part with no open turn
  p.flag("spont");
  await p.until("spontaneous part", () => p.chatEvents().some((e) => e.kind === "chat-block" && e.json.text === "Unasked note"));
  const all = p.chatEvents();
  const part = all.find((e) => e.kind === "chat-block" && e.json.text === "Unasked note")!;
  check(/^srv-/.test(part.json.turn) && !["a", "b"].includes(part.json.turn), `turn of the unasked part is ${part.json.turn}`);
  check(all.some((e) => e.kind === "chat-turn-start" && e.json.turn === part.json.turn), "no turn start for the server-named turn");
  console.log("PASS 21.2");
} finally {
  await p.cleanup();
}
