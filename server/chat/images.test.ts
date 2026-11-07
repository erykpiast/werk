import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshProject } from "../../test/project";
import { foldLog } from "../map/fold";
import { openStore } from "../map/store";
import { routes } from "../routes/router";
import { makeHandler } from "../serve/handler";
import { startLive } from "../serve/live";
import { TOKEN_HEADER } from "../serve/trust";
import { OPEN_REQUEST } from "./image-lines";

const project = freshProject();
const mapDir = () => join(project.dir, ".werk");
let scriptDir: string;
let scriptPath: string;
const closers: (() => void)[] = [];

beforeEach(() => {
  scriptDir = mkdtempSync(join(tmpdir(), "werk-image-script-"));
  scriptPath = join(scriptDir, "script.json");
  process.env.WERK_AGENT_SCRIPT = scriptPath;
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        chat: {
          replies: [
            [
              { event: { type: "system", subtype: "init", session_id: "s1" } },
              { event: { type: "result", is_error: false, duration_ms: 1, total_cost_usd: 0 } },
            ],
          ],
        },
      },
    }),
  );
});
afterEach(() => {
  for (const close of closers.splice(0)) close();
  delete process.env.WERK_AGENT_SCRIPT;
  rmSync(scriptDir, { recursive: true, force: true });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

async function serve() {
  const store = await openStore(mapDir());
  const live = startLive(mapDir());
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: makeHandler({ project: "p", pid: 1, live, read: () => foldLog(""), store }, routes),
  });
  closers.push(() => {
    live.close();
    void server.stop(true);
  });
  const base = `http://127.0.0.1:${server.port}`;
  const upload = (body: BodyInit, token: string | undefined = live.token) =>
    fetch(`${base}/api/chat/image`, {
      method: "POST",
      body,
      headers: token ? { [TOKEN_HEADER]: token } : {},
    });
  const send = (body: unknown) =>
    fetch(`${base}/api/chat/send`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { [TOKEN_HEADER]: live.token },
    });
  return { base, live, upload, send };
}

const messages = () => {
  const path = `${scriptPath}.launches.jsonl`;
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((r) => r.type === "message");
};

async function until(probe: () => boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (!probe()) {
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(20);
  }
}

describe("an uploaded image", () => {
  test("a PNG is stored under a new name in an attachments folder with its own ignore file", async () => {
    const { upload } = await serve();
    const res = await upload(PNG);
    const { name } = (await res.json()) as { name: string };
    expect(res.status).toBe(200);
    expect(name).toMatch(/^\d+-[0-9a-f]{12}\.png$/);
    const dir = join(mapDir(), "attachments");
    expect(new Uint8Array(readFileSync(join(dir, name)))).toEqual(PNG);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toContain("*");
  });

  test("a text file is refused with its reason, whatever its name or claimed type", async () => {
    const { upload } = await serve();
    const res = await upload(new File(["not an image"], "shot.png", { type: "image/png" }));
    expect(res.status).toBe(415);
    expect(((await res.json()) as { error: string }).error).toContain("not a PNG");
    expect(existsSync(join(mapDir(), "attachments"))).toBe(false);
  });

  test("an image over 20 MB is refused", async () => {
    const { upload } = await serve();
    const big = new Uint8Array(20 * 1024 * 1024 + 1);
    big.set(PNG);
    const res = await upload(big);
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: string }).error).toContain("20 MB");
  });

  test("an upload without the token is refused", async () => {
    const { upload } = await serve();
    expect((await upload(PNG, "")).status).toBe(403);
  });

  test("a stored image is served by its plain name, and nothing else is", async () => {
    const { upload, base } = await serve();
    const { name } = (await (await upload(PNG)).json()) as { name: string };
    const got = await fetch(`${base}/api/chat/image/${name}`);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(PNG);
    for (const bad of [".gitignore", "..%2Flog.jsonl", "%2e%2e%2f%2e%2e%2fpackage.json", "%zz"]) {
      expect((await fetch(`${base}/api/chat/image/${bad}`)).status).toBe(404);
    }
    expect((await fetch(`${base}/api/chat/image/${"0".repeat(12)}-aaaaaaaaaaaa.png`)).status).toBe(
      404,
    );
  });
});

describe("a send with images", () => {
  test("the agent hears one line per token that maps it to its stored path, and asks it to open", async () => {
    const { upload, send } = await serve();
    const { name } = (await (await upload(PNG)).json()) as { name: string };
    const res = await send({
      text: "see [Image #1]",
      turn: "t1",
      images: [{ n: 1, name }],
    });
    expect(res.status).toBe(200);
    await until(() => messages().length === 1);
    const heard = messages()[0].text as string;
    const path = join(mapDir(), "attachments", name);
    expect(heard).toContain(`[Image #1] is the file ${path}`);
    expect(heard).toContain(OPEN_REQUEST);
  });

  test("a name the server never stored is refused and no agent starts", async () => {
    const { send } = await serve();
    for (const name of ["20260101-aaaaaaaaaaaa.png", "../log.jsonl", 7, undefined]) {
      const res = await send({ text: "x [Image #1]", turn: "t1", images: [{ n: 1, name }] });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toContain("not stored");
    }
    await Bun.sleep(150);
    expect(messages()).toHaveLength(0);
  });

  test("a bad images field is refused", async () => {
    const { send } = await serve();
    expect((await send({ text: "x", turn: "t1", images: "no" })).status).toBe(400);
    expect((await send({ text: "x", turn: "t1", images: [{ name: "a" }] })).status).toBe(400);
  });
});
