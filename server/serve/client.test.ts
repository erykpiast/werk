import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { builtClient } from "./client";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function dist(): string {
  const dir = mkdtempSync(join(tmpdir(), "werk-dist-"));
  dirs.push(dir);
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<html>built</html>");
  writeFileSync(join(dir, "assets", "app.js"), "js");
  return dir;
}

const get = (path: string) => new Request(`http://127.0.0.1${path}`);

test("the built client gives its page and its files", async () => {
  const client = builtClient(dist());
  expect(await client.page()).toBe("<html>built</html>");
  const file = await client.asset(get("/assets/app.js"));
  expect(await file?.text()).toBe("js");
});

test("the built client has no file for a missing path, the page file, or a path outside its folder", async () => {
  const client = builtClient(dist());
  expect(await client.asset(get("/assets/none.js"))).toBeUndefined();
  expect(await client.asset(get("/index.html"))).toBeUndefined();
  expect(await client.asset(get("/%2e%2e/%2e%2e/etc/passwd"))).toBeUndefined();
});

test("a built client with no output folder has no page", async () => {
  const client = builtClient(join(tmpdir(), "werk-no-such-dist"));
  expect(await client.page()).toBeUndefined();
  client.close();
});
