import { Project, check, sleep } from "./chat_lib";
const p = new Project();
try {
  p.addRetryCard();
  await p.start();
  const sendWait = async (body: Record<string, unknown>) => {
    const r = await p.send(body);
    check(r.status === 200, `send ${body.turn} refused: ${r.body}`);
    await p.until(`turn ${body.turn} end`, () => p.turnEnded(body.turn as string));
  };
  await sendWait({ text: "Make it three tries", card: "retry", turn: "t1" });
  await sendWait({ text: "And log each try", card: "retry", turn: "t2" });
  p.flag("exit");
  await p.until("agent exit", () => require("node:fs").existsSync(`${p.fake}/exited`));
  await sleep(600);
  await sendWait({ text: "Why did it stop?", card: "retry", turn: "t3" });
  const t = p.userTexts();
  check(t.length === 3, `agent heard ${t.length} messages`);
  const [m1, m2, m3] = t;
  for (const needle of ["[the map is now at #retry — Checkout retries]", "status: open", "why: A failed charge is tried again before the order fails.", 'children: #retry-log "Each try is logged"', "Make it three tries"]) {
    check(m1.text.includes(needle), `first message lacks: ${needle}\n${m1.text}`);
  }
  check(m2.text.split("\n")[0] === "[still on #retry — Checkout retries]", `second first line: ${m2.text.split("\n")[0]}`);
  check(!m2.text.includes("why:") && !m2.text.includes("children:"), "second message repeats the whole card");
  check(m2.text.includes("And log each try"), "second message lost the words");
  check(m1.launch === 1 && m2.launch === 1 && m3.launch === 2, `launches are ${m1.launch} ${m2.launch} ${m3.launch}`);
  check(m3.text.startsWith("[the map is now at #retry — Checkout retries]") && m3.text.includes("why:") && m3.text.includes("children:"), `third message lacks the whole block:\n${m3.text}`);
  // home view
  await sendWait({ text: "Where are we?", turn: "t4" });
  const home = p.userTexts()[3].text;
  check(home.includes("#what"), `home message does not name the home card:\n${home}`);
  check(home.includes("Where are we?"), "home message lost the words");
  // unknown card
  await sendWait({ text: "Is this there?", card: "no-such-card", turn: "t5" });
  const unknown = p.userTexts()[4].text;
  check(unknown.includes("#no-such-card") && unknown.includes("the map holds no card with this id"), `unknown message:\n${unknown}`);
  check(unknown.includes("Is this there?"), "unknown message lost the words");
  console.log("PASS 21.3");
} finally {
  await p.cleanup();
}
