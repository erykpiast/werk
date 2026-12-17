// Helpers of the ui-board/04 steps: a decided card in a copied project, a target, a server that carries the scripted agent, and the board events of a run.
import { assert, browser, check, env, freePort, main, planScript, project, type Project, until } from "./lib";
import { setTarget } from "./plan-run-lib";
import { livePid, planStart, planEnd, runStart } from "./card-lib";

export { assert, browser, check, until, setTarget, livePid, planStart, planEnd, runStart, planScript };

/** Adds one decided card with the given parent, with the commands a person would use. */
export function decided(p: Project, id: string, title: string, parent = "what") {
  const steps = [
    ["add", id, "--title", title, "--why", "w", "--parent", parent, "--who", "me"],
    ["accept", id, "--actor", "you"],
    ["kill", id, "--form", "revisit"],
    ["status", id, "decided"],
  ];
  for (const s of steps) {
    const r = p.run(...s);
    if (r.code !== 0) throw new Error(`${s.join(" ")}: ${r.err}${r.out}`);
  }
}

/** Adds one open card (accepted, not decided). */
export function openCard(p: Project, id: string, title: string, parent = "what") {
  for (const s of [
    ["add", id, "--title", title, "--why", "w", "--parent", parent, "--who", "me"],
    ["accept", id, "--actor", "you"],
  ]) {
    const r = p.run(...s);
    if (r.code !== 0) throw new Error(`${s.join(" ")}: ${r.err}${r.out}`);
  }
}

export function link(p: Project, from: string, to: string) {
  const r = p.run("link", from, to, "--type", "depends_on", "--why", "it needs it");
  if (r.code !== 0) throw new Error(`link: ${r.err}${r.out}`);
}

/** A server on a port of the range; the scripted agent file of the project reaches the processes it spawns. */
export async function serverOf(p: Project) {
  const port = await freePort();
  const proc = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
    cwd: p.dir,
    env: env({ WERK_AGENT_SCRIPT: p.scriptPath }),
    stdout: "pipe",
    stderr: "pipe",
  });
  const url = `http://127.0.0.1:${port}`;
  await until(
    "the server",
    async () => {
      try {
        return (await fetch(`${url}/api/board`)).ok;
      } catch {
        return false;
      }
    },
    90000,
  );
  return {
    url,
    stop: async () => {
      proc.kill("SIGTERM");
      await Promise.race([proc.exited, Bun.sleep(5000)]);
      proc.kill("SIGKILL");
    },
  };
}

/** Runs the body with a project whose servers and spawned processes are stopped at the end. */
export async function withProject(body: (p: Project, servers: { start: () => ReturnType<typeof serverOf> }) => Promise<void>) {
  const p = project();
  const running: Awaited<ReturnType<typeof serverOf>>[] = [];
  try {
    await body(p, {
      start: async () => {
        const s = await serverOf(p);
        running.push(s);
        return s;
      },
    });
  } finally {
    for (const s of running) await s.stop();
    // Stop any detached plan process of the project.
    for (const e of p.events()) {
      const pid = e.pid as number | undefined;
      if (e.type === "plan_started" && pid && pid !== process.pid) {
        try { process.kill(pid, "SIGKILL"); } catch {}
      }
    }
    p.done();
  }
}

void browser; void check; void assert; void livePid;
