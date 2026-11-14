// v0/05 steps: the fake agent that stands in for the real one, started from the checkout's fake-bin.
import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { check, fakeBin, fakeEnv, records, run, scratch, until, work, writeScript } from "./b_common";

const scenario = process.argv[2] as string;
const dir = scratch("werk-b05-");
const script = join(dir, "script.json");
const env = fakeEnv(script, { WERK_AGENT_ROLE: "x" });
const assistant = (id: string, text: string) => ({
  type: "assistant",
  session_id: "s1",
  message: { id, content: [{ type: "text", text }] },
});
const user = (text: string) => `${JSON.stringify({ type: "user", message: { role: "user", content: text } })}\n`;
const answer = (id: string, behavior: string) =>
  `${JSON.stringify({ type: "control_response", response: { request_id: id, response: { behavior } } })}\n`;

type Agent = {
  proc: ReturnType<typeof Bun.spawn>;
  lines: any[];
  err: () => string;
  send: (text: string) => void;
  close: () => void;
  exit: Promise<number>;
};
/** Starts the fake agent as werk does: the role in the environment, the work folder as start folder. */
function start(role: string, args: string[] = []): Agent {
  const proc = Bun.spawn(["claude", ...args], {
    cwd: work,
    env: { ...env, WERK_AGENT_ROLE: role },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  const lines: any[] = [];
  let err = "";
  void (async () => {
    let buf = "";
    const dec = new TextDecoder();
    for await (const chunk of proc.stdout as unknown as AsyncIterable<Uint8Array>) {
      buf += dec.decode(chunk, { stream: true });
      let at = buf.indexOf("\n");
      while (at >= 0) {
        const l = buf.slice(0, at).trim();
        buf = buf.slice(at + 1);
        at = buf.indexOf("\n");
        if (l) lines.push(JSON.parse(l));
      }
    }
  })();
  void (async () => {
    for await (const c of proc.stderr as unknown as AsyncIterable<Uint8Array>) err += new TextDecoder().decode(c);
  })();
  return {
    proc,
    lines,
    err: () => err,
    send(text) {
      proc.stdin.write(text.startsWith("{") ? text : user(text));
      void proc.stdin.flush();
    },
    close() {
      proc.stdin.end();
    },
    exit: proc.exited,
  };
}
const texts = (a: Agent) => a.lines.filter((l) => l.type === "assistant").map((l) => l.message.content[0].text);
const results = (a: Agent) =>
  a.lines.filter((l) => l.type === "user").map((l) => l.message.content[0] as { tool_use_id: string; is_error: boolean });

// The fake agent is found first on the search list; make sure the bin folder exists in this checkout.
check(existsSync(`${fakeBin}/claude`), "the fake agent is missing from test/fake-bin");
process.env.PATH = env.PATH;

await run(async () => {
  if (scenario === "05.1") {
    writeScript(script, {
      chat: { replies: [[{ event: assistant("m1", "first answer") }], [{ event: assistant("m2", "second answer") }]] },
    });
    const a = start("chat", ["-p", "--x"]);
    a.send("hello");
    await until(() => texts(a).length >= 1, "the first answer");
    check(texts(a)[0] === "first answer", `first reply: ${JSON.stringify(texts(a))}`);
    check(texts(a).length === 1, "the second answer came before the second message");
    a.send("again");
    await until(() => texts(a).length >= 2, "the second answer");
    check(texts(a)[1] === "second answer", `second reply: ${JSON.stringify(texts(a))}`);
    a.close();
    const code = await a.exit;
    check(code === 0, `exit code ${code}: ${a.err()}`);
    check(a.err() === "", `error output: ${a.err()}`);
    const rec = records(script);
    const launches = rec.filter((r) => r.type === "launch");
    check(launches.length === 1 && launches[0].role === "chat", `launch: ${JSON.stringify(launches)}`);
    check(JSON.stringify(launches[0].args) === JSON.stringify(["-p", "--x"]), "launch args");
    const msgs = rec.filter((r) => r.type === "message").map((r) => r.text);
    check(JSON.stringify(msgs) === JSON.stringify(["hello", "again"]), `messages: ${JSON.stringify(msgs)}`);
  } else if (scenario === "05.2") {
    writeScript(script, {
      worker: {
        replies: [[{ event: assistant("m1", "reply one") }], [{ event: assistant("m2", "reply two") }]],
        exit: 0,
      },
    });
    const one = async (n: number, text: string) => {
      const a = start("worker", ["--print", `--n${n}`]);
      a.send(text);
      const code = await a.exit;
      return { a, code };
    };
    const first = await one(1, "go one");
    check(texts(first.a)[0] === "reply one", `first launch output: ${JSON.stringify(first.a.lines)}`);
    check(first.code === 0, `first exit code ${first.code}`);
    const second = await one(2, "go two");
    check(texts(second.a)[0] === "reply two", `second launch output: ${JSON.stringify(second.a.lines)}`);
    check(second.code === 0, `second exit code ${second.code}`);
    const third = await one(3, "go three");
    check(third.code !== 0, "the third launch did not fail");
    check(/2 replies/.test(third.a.err()), `third launch error: ${third.a.err()}`);
    check(texts(third.a).length === 0, "the third launch printed a reply");
    const rec = records(script);
    const launches = rec.filter((r) => r.type === "launch" && r.role === "worker");
    check(launches.length === 3, `launches: ${launches.length}`);
    for (const [i, l] of launches.entries()) {
      check(JSON.stringify(l.args) === JSON.stringify(["--print", `--n${i + 1}`]), `args of launch ${i + 1}: ${JSON.stringify(l.args)}`);
    }
    const msgs = rec.filter((r) => r.type === "message").map((r) => [r.launch, r.text]);
    check(
      JSON.stringify(msgs) === JSON.stringify([[1, "go one"], [2, "go two"], [3, "go three"]]),
      `messages: ${JSON.stringify(msgs)}`,
    );
  } else if (scenario === "05.3") {
    writeScript(script, { worker: { replies: [[{ ask: { id: "ask-1", tool: "Bash", input: { command: "ls" } } }, { crash: true }]] } });
    const a = start("worker");
    a.send("go");
    const code = await a.exit;
    const reqs = a.lines.filter((l) => l.type === "control_request");
    check(reqs.length === 1 && reqs[0].request_id === "ask-1", `permission request: ${JSON.stringify(a.lines)}`);
    check(results(a).filter((r) => r.tool_use_id === "ask-1").length === 0, "a tool result for the ask exists");
    check(a.lines.filter((l) => l.type === "result").length === 0, "a result line exists");
    check(code !== 0, `the agent exited with ${code}, expected a crash`);
  } else if (scenario === "05.4") {
    writeScript(script, {
      chat: {
        replies: [
          [{ ask: { id: "a1", tool: "Bash", input: { command: "ls" } } }, { event: assistant("m1", "continuing") }],
          [{ ask: { id: "a2", tool: "Bash", input: { command: "pwd" } } }],
        ],
      },
    });
    const a = start("chat");
    a.send("run it");
    await until(
      () => a.lines.some((l) => l.type === "control_request") && texts(a).includes("continuing"),
      "the request and the line continuing, with no answer sent",
    );
    check(a.lines.find((l) => l.type === "control_request").request_id === "a1", "request id a1");
    check(results(a).length === 0, "a result came before any answer");
    a.send(answer("a1", "allow"));
    await until(() => results(a).some((r) => r.tool_use_id === "a1"), "the tool result of a1");
    check(results(a).find((r) => r.tool_use_id === "a1")?.is_error === false, "an allowed ask gave an error result");
    a.send("another");
    await until(() => a.lines.filter((l) => l.type === "control_request").length >= 2, "the second ask");
    check(results(a).filter((r) => r.tool_use_id === "a2").length === 0, "a2 settled before the close");
    a.close();
    const code = await a.exit;
    const r2 = results(a).find((r) => r.tool_use_id === "a2");
    check(r2 !== undefined, `no result for a2: ${JSON.stringify(a.lines)}`);
    check(r2?.is_error === true, "the open ask did not settle as denied");
    check(code === 0, `exit code ${code}: ${a.err()}`);
  } else if (scenario === "05.5") {
    const outside = join(dir, "outside");
    mkdirSync(outside);
    symlinkSync(outside, join(work, "link"));
    writeScript(script, {
      worker: { replies: [[{ edit: { path: "link/evil.txt", content: "x" } }]] },
    });
    const a = start("worker", ["--flag-a"]);
    a.send("write it");
    const code = await a.exit;
    check(code !== 0, "the launch did not fail");
    check(/outside|path|link/i.test(a.err()), `error text: ${a.err()}`);
    check(!existsSync(join(outside, "evil.txt")), "a file exists outside the project");
    const rec = records(script);
    const l = rec.find((r) => r.type === "launch");
    check(l?.role === "worker" && JSON.stringify(l.args) === JSON.stringify(["--flag-a"]), `launch record: ${JSON.stringify(rec)}`);
  } else throw new Error(`unknown scenario ${scenario}`);
});
