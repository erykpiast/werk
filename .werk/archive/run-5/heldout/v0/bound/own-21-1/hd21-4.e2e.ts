import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { expect, test } from "@playwright/test";
import { env, project, removeAll, repoCopy, serve } from "./hd21-lib.ts";

const files = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? files(join(d, n)) : [join(d, n)]));

test("21.4 a built client is served without Vite", async ({ page }) => {
	const app = repoCopy();
	const dir = project();
	let s: Awaited<ReturnType<typeof serve>> | undefined;
	try {
		const made = spawnSync("make", ["build"], { cwd: app, env: env(), encoding: "utf8", timeout: 240000 });
		expect(made.status, `make build:\n${made.stdout}${made.stderr}`).toBe(0);
		const built = join(app, "dist", "client");
		expect(existsSync(join(built, "index.html")), "the build writes index.html").toBe(true);
		const ignored = spawnSync("git", ["check-ignore", "-q", "dist/client/index.html"], { cwd: app });
		expect(ignored.status, "the ignore list names the output folder").toBe(0);

		s = await serve(app, dir, false);
		const asked: { path: string; status: number }[] = [];
		page.on("response", (r) => void asked.push({ path: new URL(r.url()).pathname, status: r.status() }));
		await page.goto(s.url);
		await expect(page.locator("#header-row-1")).toBeAttached();
		await expect(page.locator("#header-row-2")).toBeAttached();
		await expect(page.locator("#view-slot")).toBeAttached();
		await expect(page.locator("#chat-log")).toBeAttached();
		await expect(page.locator("#chat-header-row")).toBeAttached();
		await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
		await page.getByRole("textbox", { name: "Message" }).fill("typed");
		await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("typed");
		expect(asked.some((a) => a.path.startsWith("/assets/")), "assets are requested").toBe(true);
		expect(asked.filter((a) => a.path !== "/" && a.status >= 400), "no failed request").toEqual([]);
		expect(asked.some((a) => /^\/(@vite|@react-refresh|@id|node_modules|client)/.test(a.path)), "no Vite path").toBe(false);
		// Every built file, except the page, comes from the output folder byte for byte.
		for (const f of files(built)) {
			const path = `/${relative(built, f)}`;
			if (path === "/index.html") continue;
			const r = await fetch(s.url + path);
			expect(r.status, path).toBe(200);
			expect(Buffer.from(await r.arrayBuffer()).equals(readFileSync(f)), `${path} equals the built file`).toBe(true);
		}
		expect((await fetch(`${s.url}/@vite/client`)).headers.get("content-type") ?? "").not.toMatch(/javascript/);
		expect(s.output()).not.toMatch(/vite/i);
	} finally {
		s?.stop();
		removeAll(app, dirname(dir));
	}
});
