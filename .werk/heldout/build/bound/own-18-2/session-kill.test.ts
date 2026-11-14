import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { isRunning } from "../server/board/running";
import { openBoard } from "../server/board/store";

setDefaultTimeout(60000);
const base = process.env.WERK_BASE as string;

describe("08.4 kill", () => {
  test("killed builder: start stays, no end, not running", async () => {
    await loadBoardEventTypes();
    const dir = mkdtempSync(join(tmpdir(), "werk-heldout-sk-"));
    try {
      cpSync(base, dir, { recursive: true });
      const map = join(dir, ".werk");
      const proc = Bun.spawn(["sleep", "60"]);
      const board = await openBoard(map);
      board.write([{ type: "session_started", session: "b-1", pid: proc.pid, log: "sessions/b-1.jsonl", at: new Date().toISOString() }]);
      expect(isRunning(board.read().board, "b-1")).toBe(true);
      process.kill(proc.pid, "SIGKILL");
      await proc.exited;
      const text = readFileSync(join(map, "board.jsonl"), "utf8");
      expect(text).toContain("session_started");
      expect(text).not.toContain("session_ended");
      const folded = foldBoard(text).board;
      expect(folded.sessions?.["b-1"]?.ended).toBe(false);
      expect(isRunning(folded, "b-1")).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
