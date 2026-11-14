import { expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAgent } from "../server/agent/runner";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { isRunning } from "../server/board/running";
import { openBoard } from "../server/board/store";

setDefaultTimeout(60000);
const base = process.env.WERK_BASE as string;
const fakeBin = join(import.meta.dirname, "..", "test", "fake-bin");

test("08.4 a builder killed from outside has no end event and does not read as running", async () => {
  await loadBoardEventTypes();
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-kb-"));
  try {
    cpSync(base, join(dir, "p"), { recursive: true });
    const map = join(dir, "p", ".werk");
    const script = join(dir, "script.json");
    writeFileSync(script, JSON.stringify({ roles: { builder: { replies: [[{ event: { type: "assistant", text: "hi" } }]], hang: true } } }));
    let pid = 0;
    let session = "";
    let sawRunning = false;
    const board = await openBoard(map);
    const done = runAgent({
      role: "builder",
      cwd: join(dir, "p"),
      prompt: "go",
      run: "r1",
      mapDir: map,
      baseEnv: { PATH: `${fakeBin}:${process.env.PATH}`, WERK_AGENT_SCRIPT: script, WERK_LOG: "/x/l", WERK_BOARD: "/x/b", WERK_PIPELINE: "/x/p" },
      onStart: (agent: { pid?: number }, s: string) => {
        pid = agent.pid as number;
        session = s;
        setTimeout(() => {
          const b = foldBoard(readFileSync(join(map, "board.jsonl"), "utf8")).board;
          sawRunning = isRunning(b, s);
          process.kill(pid, "SIGKILL");
        }, 500);
      },
    } as never);
    await done;
    const text = readFileSync(join(map, "board.jsonl"), "utf8");
    const started = text.split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.type === "session_started");
    expect(started.pid).toBe(pid);
    expect(started.log).toBeTruthy();
    expect(sawRunning).toBe(true);
    expect(text).not.toContain("session_ended");
    const after = foldBoard(text).board;
    expect(after.sessions?.[session]?.ended).toBe(false);
    expect(isRunning(after, session)).toBe(false);
    void board;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
