import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  folder,
  MAIN,
  mapOf,
  post,
  projects,
  scratch,
  sh,
  startServer,
  stopServer,
  until,
  withHome,
  withServer,
} from "./b-lib.ts";

const titles = async (url: string, name: string) =>
  (await mapOf(url, name)).map((c) => c.title);

test("13.1 two projects added through the folder dialog each open under their own address", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "shop"), [["checkout", "Checkout"]]);
      await folder(join(root, "blog"), [["landing", "Landing"]]);
      await folder(join(root, "start"), [], false);
      await withServer(join(root, "start"), home.env, async (s) => {
        expect(await projects(s.url)).toEqual([]);
        home.pick(join(root, "shop"));
        expect((await post(s.url, "/api/projects", {})).status).toBe(200);
        home.pick(join(root, "blog"));
        expect((await post(s.url, "/api/projects", {})).status).toBe(200);
        expect((await projects(s.url)).map((p) => p.name)).toEqual([
          "shop",
          "blog",
        ]);
        const shop = await titles(s.url, "shop");
        expect(shop).toContain("Checkout");
        expect(shop).not.toContain("Landing");
        const blog = await titles(s.url, "blog");
        expect(blog).toContain("Landing");
        expect(blog).not.toContain("Checkout");
        expect(
          (await fetch(`${s.url}/p/nothing/api/map`)).status,
        ).toBeGreaterThanOrEqual(400);
      });
    }),
  ));

test("13.2 two folders with the same name get readable names", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "work", "api"), [["a-work", "Work card"]]);
      await folder(join(root, "home", "api"), [["a-home", "Home card"]]);
      await folder(join(root, "start"), [], false);
      await withServer(join(root, "start"), home.env, async (s) => {
        home.pick(join(root, "work", "api"));
        await post(s.url, "/api/projects", {});
        home.pick(join(root, "home", "api"));
        await post(s.url, "/api/projects", {});
        expect((await projects(s.url)).map((p) => p.name)).toEqual([
          "api",
          "api (home)",
        ]);
        expect(await titles(s.url, "api")).toContain("Work card");
        expect(await titles(s.url, "api (home)")).toContain("Home card");
      });
    }),
  ));

test("13.3 a folder with no git repository is refused until the person agrees to create one", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "notes"), [], false);
      await folder(join(root, "start"), [], false);
      await withServer(join(root, "start"), home.env, async (s) => {
        home.pick(join(root, "notes"));
        const refused = await post(s.url, "/api/projects", {});
        expect(refused.status).toBeGreaterThanOrEqual(400);
        const body = (await refused.json()) as {
          message?: string;
          offer?: string;
        };
        expect(body.message).toMatch(/git/i);
        expect(body.offer).toBeTruthy();
        expect(await projects(s.url)).toEqual([]);
        // The person declines: nothing is created and the list stays empty.
        expect(existsSync(join(root, "notes", ".git"))).toBe(false);
        // The person agrees.
        const agreed = await post(s.url, "/api/projects", {
          path: join(root, "notes"),
          git: true,
        });
        expect(agreed.status).toBe(200);
        expect((await projects(s.url)).map((p) => p.name)).toEqual(["notes"]);
        expect(
          (await mapOf(s.url, "notes"))
            .map((c) => c.id)
            .filter((id) => id !== "what" && id !== "how"),
        ).toEqual([]);
        expect(existsSync(join(root, "notes", ".git"))).toBe(true);
      });
    }),
  ));

test("13.4 a removed project returns with its earlier cards", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "shop"), [["checkout", "Checkout"]]);
      await folder(join(root, "start"), [], false);
      await withServer(join(root, "start"), home.env, async (s) => {
        home.pick(join(root, "shop"));
        await post(s.url, "/api/projects", {});
        expect(
          (await post(s.url, "/api/projects/remove", { name: "shop" })).status,
        ).toBe(200);
        expect((await projects(s.url)).map((p) => p.name)).not.toContain(
          "shop",
        );
        expect(existsSync(join(root, "shop", ".werk", "log.jsonl"))).toBe(true);
        home.pick(join(root, "shop"));
        await post(s.url, "/api/projects", {});
        expect((await projects(s.url)).map((p) => p.name)).toContain("shop");
        expect(await titles(s.url, "shop")).toContain("Checkout");
      });
    }),
  ));

test("13.5 a second start adds its folder to the running server and exits", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "shop"), [["checkout", "Checkout"]]);
      await folder(join(root, "blog"), [["landing", "Landing"]]);
      const first = await startServer(join(root, "shop"), home.env);
      try {
        // The first start serves its own folder: add it as the person would, then start again from blog.
        home.pick(join(root, "shop"));
        await post(first.url, "/api/projects", {});
        expect((await projects(first.url)).map((p) => p.name)).toEqual([
          "shop",
        ]);
        const pidBefore = (
          (await (await fetch(`${first.url}/api/ping`)).json()) as {
            pid: number;
          }
        ).pid;
        const second = await sh(join(root, "blog"), MAIN, ["serve"], home.env);
        expect(second.code).toBe(0);
        expect((await projects(first.url)).map((p) => p.name)).toEqual([
          "shop",
          "blog",
        ]);
        expect(home.opened().some((u) => u.includes("/p/blog"))).toBe(true);
        const ps = Bun.spawnSync(["ps", "-axo", "command"])
          .stdout.toString()
          .split("\n");
        const servers = ps.filter(
          (l) =>
            /(^|\/)bun( --hot)? .*main\.ts serve/.test(l) && l.includes(MAIN),
        );
        expect(servers.length).toBeLessThanOrEqual(2); // the one server and its hot-reload child
        expect(
          (
            (await (await fetch(`${first.url}/api/ping`)).json()) as {
              pid: number;
            }
          ).pid,
        ).toBe(pidBefore);
      } finally {
        await stopServer(first);
      }
    }),
  ));

test("13.6 a broken project list stops the server and stays unchanged", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "start"), [], false);
      const list = join(home.dir, "projects.json");
      writeFileSync(list, "{ this is not json");
      const r = await sh(
        join(root, "start"),
        MAIN,
        ["serve", "--port", "0"],
        home.env,
      );
      expect(r.code).not.toBe(0);
      expect(r.out + r.err).toContain(list);
      expect(readFileSync(list, "utf8")).toBe("{ this is not json");
    }),
  ));
void until;
