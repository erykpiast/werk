// Installs the target's dependencies from its lockfile for a held-out checkout. See #val-heldout-install.
// Runs that start together share one install: it goes into a store keyed by the manifest and the
// lockfile, and each checkout links to it.
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export type InstallResult = { ok: true } | { ok: false; output: string };

/** Runs the install in a folder that holds the manifest and the lockfile. */
export type InstallExec = (cwd: string, frozen: boolean) => Promise<InstallResult>;

const LOCKFILES = ["bun.lock", "bun.lockb"];

export const runBunInstall: InstallExec = async (cwd, frozen) => {
  try {
    const proc = Bun.spawn(["bun", "install", ...(frozen ? ["--frozen-lockfile"] : [])], {
      cwd,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return code === 0 ? { ok: true } : { ok: false, output: `${out}${err}` };
  } catch (error) {
    return { ok: false, output: String(error) };
  }
};

const inflight = new Map<string, Promise<InstallResult>>();

/** The key of one install: the manifest and the lockfile it was made from. */
function keyOf(tree: string, lock: string | undefined): string {
  const hash = createHash("sha256").update(readFileSync(join(tree, "package.json")));
  if (lock !== undefined) hash.update(readFileSync(join(tree, lock)));
  return hash.digest("hex").slice(0, 16);
}

async function install(
  tree: string,
  lock: string | undefined,
  dir: string,
  exec: InstallExec,
): Promise<InstallResult> {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  cpSync(join(tree, "package.json"), join(dir, "package.json"));
  if (lock !== undefined) cpSync(join(tree, lock), join(dir, lock));
  const result = await exec(dir, lock !== undefined);
  if (!result.ok) {
    rmSync(dir, { recursive: true, force: true });
    return result;
  }
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  writeFileSync(join(dir, ".installed"), "");
  return result;
}

/**
 * Makes the target's dependencies available in `tree`. A tree with no manifest needs none. The install
 * runs once for one manifest and lockfile: a second call waits for the first, and a later call finds it done.
 */
export async function ensureInstalled(
  tree: string,
  store: string,
  exec: InstallExec = runBunInstall,
): Promise<InstallResult> {
  if (!existsSync(join(tree, "package.json")) || existsSync(join(tree, "node_modules"))) {
    return { ok: true };
  }
  const lock = LOCKFILES.find((name) => existsSync(join(tree, name)));
  const key = keyOf(tree, lock);
  const dir = join(store, key);
  const id = `${store}:${key}`;
  let pending = inflight.get(id);
  if (!pending) {
    pending = existsSync(join(dir, ".installed"))
      ? Promise.resolve<InstallResult>({ ok: true })
      : install(tree, lock, dir, exec);
    inflight.set(id, pending);
    pending.then(
      () => inflight.delete(id),
      () => inflight.delete(id),
    );
  }
  const result = await pending;
  if (!result.ok) return result;
  symlinkSync(join(dir, "node_modules"), join(tree, "node_modules"));
  return result;
}
