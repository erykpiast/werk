import { Project, check, sleep } from "./chat_lib";
const p = new Project();
try {
  p.addRetryCard();
  p.flag("tool-state");
  await p.start();
  check((await p.send({ text: "Make it three tries", card: "retry", turn: "t1" })).status === 200, "first send refused");
  await p.until("turn t1 end", () => p.turnEnded("t1"));
  check((await p.send({ text: "And log each try", card: "retry", turn: "t2" })).status === 200, "second send refused");
  await p.until("turn t2 end", () => p.turnEnded("t2"));
  const ev = p.chatEvents();
  const idx = (kind: string, turn: string) => ev.map((e, i) => (e.kind === kind && e.json.turn === turn ? i : -1)).filter((i) => i >= 0);
  for (const turn of ["t1", "t2"]) {
    const start = idx("chat-turn-start", turn);
    const end = idx("chat-turn-end", turn);
    check(start.length === 1 && end.length === 1, `${turn}: want one start and one end`);
    const inside = ev.slice(start[0] + 1, end[0]);
    check(inside.length > 0, `${turn}: no parts`);
    check(inside.every((e) => e.json.turn === turn), `${turn}: a part names another turn`);
    check(ev.filter((e) => e.json?.turn === turn).every((e, i, a) => e === a[0] ? e.kind === "chat-turn-start" : true), `${turn}: start is not first`);
    const endEvent = ev[end[0]].json;
    check(typeof endEvent.durationMs === "number" && endEvent.durationMs > 0, `${turn}: no duration`);
    check(typeof endEvent.costUsd === "number" && endEvent.costUsd > 0, `${turn}: no cost`);
    const blocks = inside.filter((e) => e.kind === "chat-block" && e.json.block === "text");
    check(blocks.length === 1, `${turn}: want one finished text block`);
    const id = blocks[0].json.id;
    const tokens = inside.filter((e) => e.kind === "chat-token" && e.json.id === id);
    check(tokens.length >= 2, `${turn}: want streamed tokens with the block id ${id}`);
    check(ev.indexOf(tokens[tokens.length - 1]) < ev.indexOf(blocks[0]), `${turn}: tokens do not come before the block`);
    check(tokens.map((t) => t.json.text).join("") === blocks[0].json.text, `${turn}: tokens differ from the block`);
    const states = new Set(inside.filter((e) => e.kind === "chat-status").map((e) => e.json.state));
    for (const s of ["thinking", "tool", "writing"]) check(states.has(s), `${turn}: status never showed ${s}; saw ${[...states]}`);
    for (const e of inside.filter((e) => e.kind === "chat-status")) {
      check(typeof e.json.seconds === "number" && typeof e.json.tokens === "number", `${turn}: status lacks seconds or tokens`);
    }
  }
  check(idx("chat-turn-start", "t2")[0] > idx("chat-turn-end", "t1")[0], "t2 starts before t1 ends");
  console.log("PASS 21.1");
} finally {
  await p.cleanup();
}
