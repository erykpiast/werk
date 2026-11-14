import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../server/map/store";
import { runBuild } from "../server/pipeline/build-loop";
import { treePorts } from "../server/pipeline/ports";
import { boardEvents, cleanup, fakeBin, launches, made, okReply, pipelineEvents, setup, TICKET, werk } from "./lib-bind";

setDefaultTimeout(120000);
afterAll(cleanup);

const range = (text: string) => {
  const m = /RANGE=(\d+)-(\d+)/.exec(text);
  return m ? [Number(m[1]), Number(m[2])] : undefined;
};

describe("11", () => {
  test("11.4 live trees get separate port ranges, and a removed tree's range is given out again", async () => {
    // The agent prints its range and the branch of its tree. Ticket 2 holds its tree open in its check.
    const printer = { run: { command: 'echo RANGE=$WERK_PORT_FIRST-$WERK_PORT_LAST; git rev-parse --abbrev-ref HEAD' } };
    const reply = okReply(printer);
    const c = await setup("b11a", {
      builder: [reply, reply, reply, reply, reply, reply],
      tickets: ["app/1", "app/2", "app/3"],
      makefile:
        "test:\n\t@echo RANGE=$$WERK_PORT_FIRST-$$WERK_PORT_LAST\n\t@case $$(git rev-parse --abbrev-ref HEAD) in *app/2) sleep 4;; esac\n",
    });
    const saved = { ...process.env };
    process.env.PATH = `${fakeBin}:${process.env.PATH}`;
    process.env.WERK_AGENT_SCRIPT = c.script;
    process.env.WERK_GIT_PAUSE_MS = "1";
    try {
      const map = await openStore(c.map);
      const build = (id: string) =>
        runBuild({ ticketId: id, target: c.target, cap: 2, map, ticketText: TICKET, specText: "" });
      const b = build("app/2");
      await Bun.sleep(300);
      const a = build("app/1");
      const ra = await a;
      expect(ra.result).toBe("green");
      // Tree A is gone; B is still live and holds its range.
      const heldAfterA = [...treePorts.held().values()];
      const cc = build("app/3");
      const [rb, rc] = await Promise.all([b, cc]);
      expect(rb.result).toBe("green");
      expect(rc.result).toBe("green");

      const buildOf = (ticket: string) =>
        (boardEvents(c).find((e) => e.type === "build_started" && e.id === ticket) as Record<string, any>).build as string;
      const checkRange = (ticket: string) => {
        const run = buildOf(ticket);
        const ended = pipelineEvents(c).find((e) => e.type === "step_ended" && e.run === run && String(e.stepId).endsWith("-test"));
        const text = readFileSync(join(c.map, ended?.detail as string), "utf8");
        return range(text) as number[];
      };
      const agentRanges = new Map<string, number[]>();
      for (const l of launches(c)) {
        if (l.type !== "run") continue;
        const r = range(l.out);
        const branch = /werk-ticket\/(app\/\d)/.exec(l.out)?.[1];
        if (r && branch) agentRanges.set(branch, r);
      }
      const [A, B, C] = ["app/1", "app/2", "app/3"].map(checkRange);
      for (const r of [A, B, C]) expect((r as number[])[1] - (r as number[])[0] + 1).toBe(100);
      expect(A[1] < B[0] || B[1] < A[0]).toBe(true);
      expect(agentRanges.get("app/1")).toEqual(A);
      expect(agentRanges.get("app/2")).toEqual(B);
      expect(agentRanges.get("app/3")).toEqual(C);
      expect(C).toEqual(A);
      expect(heldAfterA.map((r) => [r.first, r.last])).toEqual([B]);
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
    }
  });

  test("11.5 a ticket with no checks runs the production roles, and a still-red check leaves the pass red", async () => {
    const order = join(realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-b11order-"))), "order.txt");
    made.push(join(order, ".."));
    const t = (name: string, fail = false) => `${name}:\n\t@echo ${name} >> ${order}${fail ? "; exit 1" : ""}\n`;
    const makefile = [t("test"), t("test-coverage"), t("typecheck"), t("lint", true), t("e2e")].join("");
    const c = await setup("b11b", { makefile, builder: [okReply()] });
    const noChecks = TICKET.replace(/\n## Checks\n[\s\S]*$/, "\n");
    expect(noChecks).not.toContain("make test");
    writeFileSync(join(c.map, "plans", "app", "tickets", "01-thing.md"), noChecks);
    const r = werk(c, "build", "app/1", "--cap", "1");
    const text = r.out + r.err;
    expect(existsSync(order), `no check ran; the build said: ${text}`).toBe(true);
    const ran = readFileSync(order, "utf8").split("\n").filter(Boolean);
    // the first run of each role, in order; the e2e run may or may not follow a red lint
    const firsts = ran.filter((n, i) => ran.indexOf(n) === i);
    expect(firsts.slice(0, 4)).toEqual(["test", "test-coverage", "typecheck", "lint"]);
    expect(ran.filter((n) => n === "lint")).toHaveLength(2);
    const lint = pipelineEvents(c).find((e) => e.type === "step_ended" && e.result === "red" && e.gate === "lint");
    expect(lint).toBeDefined();
    expect(lint?.exitCode).not.toBe(0);
    expect(lint?.exitCode).not.toBeNull();
    expect(typeof lint?.wallMs).toBe("number");
    expect(lint?.cause).not.toBe("flaky");
    const pass = boardEvents(c).find((e) => e.type === "pass_recorded");
    expect(pass?.result).toBe("red");
    expect(r.code).not.toBe(0);
    expect(text).not.toContain("green");
  });
});
