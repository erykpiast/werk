import { afterEach, describe, expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshProject, makeBare } from "../../../test/project";
import { LOCK_FILE, parseHolder } from "../../serve/lock";

const project = freshProject();
const mainFile = join(import.meta.dirname, "..", "main.ts");
const alive: Bun.Subprocess[] = [];
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const proc of alive.splice(0)) proc.kill("SIGKILL");
  // A killed parent leaves its child to stop itself; wait for the lock to go before removing folders.
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const lockPath = (dir: string) => join(dir, ".werk", LOCK_FILE);

/** Starts the serve verb in a folder; resolves when the lock names a port. */
async function serve(cwd: string, main = mainFile, notPid?: number) {
  const proc = Bun.spawn([process.execPath, main, "serve", "--port", "0"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  alive.push(proc);
  const holder = await waitFor(() => {
    const parsed = existsSync(lockPath(cwd)) && parseHolder(readFileSync(lockPath(cwd), "utf8"));
    return parsed && parsed.port !== undefined && parsed.pid !== notPid ? parsed : undefined;
  });
  return { proc, pid: holder.pid, port: holder.port as number };
}

async function waitFor<T>(probe: () => T | undefined | false, ms = 12000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = probe();
    if (value) return value;
    if (Date.now() > end) throw new Error("timed out waiting");
    await Bun.sleep(50);
  }
}

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("serve", () => {
  test("in an empty folder it creates a map with the two top cards decided", async () => {
    const bare = makeBare();
    cleanups.push(bare.remove);
    const { proc } = await serve(bare.dir);
    expect(existsSync(join(bare.dir, ".werk", "log.jsonl"))).toBe(true);
    const shown = Bun.spawnSync([process.execPath, mainFile, "show", "what"], { cwd: bare.dir });
    expect(shown.stdout.toString()).toContain("status: decided");
    proc.kill("SIGTERM");
    expect(await proc.exited).toBe(0);
    expect(existsSync(lockPath(bare.dir))).toBe(false);
  });

  test("in a subfolder of a project it serves the existing map and creates nothing", async () => {
    const deep = project.sub("a", "b");
    const before = readFileSync(project.logPath, "utf8");
    const { proc, port } = await serve(project.dir);
    const res = await fetch(`http://127.0.0.1:${port}/api/status`);
    expect(((await res.json()) as { project: string }).project).toBe(
      project.dir.split("/").pop() as string,
    );
    proc.kill("SIGTERM");
    await proc.exited;
    const sub = Bun.spawn([process.execPath, mainFile, "serve", "--port", "0"], {
      cwd: deep,
      stdout: "pipe",
      stderr: "pipe",
    });
    alive.push(sub);
    await waitFor(
      () =>
        existsSync(lockPath(project.dir)) &&
        readFileSync(lockPath(project.dir), "utf8").includes("port"),
    );
    expect(existsSync(join(deep, ".werk"))).toBe(false);
    expect(readFileSync(project.logPath, "utf8")).toBe(before);
  });

  test("the token reaches the page and never the server's output", async () => {
    const { proc, port } = await serve(project.dir);
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    const token = /name="werk-token" content="([^"]+)"/.exec(html)?.[1] as string;
    expect(token.length).toBeGreaterThan(16);
    await fetch(`http://127.0.0.1:${port}/api/status`);
    proc.kill("SIGTERM");
    await proc.exited;
    const output = `${await new Response(proc.stdout).text()}${await new Response(proc.stderr).text()}`;
    expect(output).toContain("serving on");
    expect(output).not.toContain(token);
  });

  test("a second serve on the project exits 1 and names the running port and process id", async () => {
    const first = await serve(project.dir);
    const second = Bun.spawn([process.execPath, mainFile, "serve", "--port", "0"], {
      cwd: project.dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    alive.push(second);
    expect(await second.exited).toBe(1);
    const err = await new Response(second.stderr).text();
    expect(err).toContain(String(first.port));
    expect(err).toContain(String(first.pid));
  });

  test("after the server is killed with no cleanup, the next serve takes the lock", async () => {
    const first = await serve(project.dir);
    process.kill(first.pid, "SIGKILL");
    alive[0]?.kill("SIGKILL");
    await waitFor(() => !isAlive(first.pid));
    expect(existsSync(lockPath(project.dir))).toBe(true);
    const next = await serve(project.dir, mainFile, first.pid);
    expect(next.pid).not.toBe(first.pid);
  });

  test("killing the parent stops the child within a second and removes the lock", async () => {
    const first = await serve(project.dir);
    first.proc.kill("SIGKILL");
    const killedAt = Date.now();
    await waitFor(() => !isAlive(first.pid), 1500);
    expect(Date.now() - killedAt).toBeLessThan(1500);
    expect(existsSync(lockPath(project.dir))).toBe(false);
  });

  test("an edit to the status route is live with the same process id and port", async () => {
    const copy = mkdtempSync(join(tmpdir(), "werk-app-"));
    cleanups.push(() => rmSync(copy, { recursive: true, force: true }));
    cpSync(join(import.meta.dirname, "..", ".."), join(copy, "server"), {
      recursive: true,
      filter: (src) => !src.endsWith(".test.ts"),
    });
    // The server's page modules import the shared Markdown renderer from the client folder.
    cpSync(join(import.meta.dirname, "..", "..", "..", "client"), join(copy, "client"), {
      recursive: true,
      filter: (src) => !src.endsWith(".test.ts") && !src.endsWith(".test.tsx"),
    });
    // The copy sits outside the checkout, so it reads the checkout's packages instead of installing them.
    symlinkSync(
      join(import.meta.dirname, "..", "..", "..", "node_modules"),
      join(copy, "node_modules"),
    );
    const first = await serve(project.dir, join(copy, "server", "cli", "main.ts"));
    const url = `http://127.0.0.1:${first.port}/api/status`;
    const answer = async () => (await (await fetch(url)).json()) as { status: string; pid: number };
    expect((await answer()).status).toBe("ok");

    const routeFile = join(copy, "server", "routes", "status.ts");
    const edited = readFileSync(routeFile, "utf8").replace('status: "ok"', 'status: "edited"');
    // A write that lands while the server is busy can go unseen by the watcher, so the same edit is written again until the reload shows.
    const end = Date.now() + 10000;
    let now = await answer();
    for (let writes = 0; now.status !== "edited" && Date.now() < end; writes++) {
      if (writes % 20 === 0) writeFileSync(routeFile, edited);
      await Bun.sleep(100);
      now = await answer();
    }
    expect(now.status).toBe("edited");
    expect(now.pid).toBe(first.pid);
    const holder = parseHolder(readFileSync(lockPath(project.dir), "utf8"));
    expect(holder).toEqual({ pid: first.pid, port: first.port });
  });

  test("a port that is not a number is refused", () => {
    const r = project.run(["serve", "--port", "abc"]);
    expect(r.code).toBe(1);
    expect(readdirSync(project.dir)).toContain(".werk");
  });
});
