import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { chatScript, textReply } from "../tests/support/chat-script.ts";
import { boot } from "./p3-lib.ts";

const REPLY =
	"# Big heading\n\nA **bold** word.\n\n```js\nconst answer = 42;\n```\n";

test("a streamed reply shows the agent state while the turn runs", async ({
	page,
}) => {
	const s = await boot({
		script: chatScript(textReply(REPLY, { tokens: 42, finish: false })),
	});
	try {
		await page.goto(`${s.url}/p/${s.name}/map`);
		const chat = page.getByLabel("Chat");
		await chat.getByLabel("Message").fill("Hello");
		await chat.getByLabel("Message").press("Enter");
		const row = chat.locator("[data-header-row]");
		await expect(row.locator(".animate-pulse")).toBeVisible();
		await expect(row.getByTestId("agent-state")).toHaveText("writing");
		await expect(row).toContainText(/\d+(\.\d+)?s/);
		await expect(row).toContainText("42 tokens");
		await expect(
			chat.getByRole("heading", { name: "Big heading" }),
		).toBeVisible();
	} finally {
		await s.stop();
		s.remove();
	}
});

test("a finished reply renders as Markdown, ends with its duration and cost, and is kept in the chat log", async ({
	page,
}) => {
	const s = await boot({ script: chatScript(textReply(REPLY)) });
	try {
		await page.goto(`${s.url}/p/${s.name}/map`);
		const chat = page.getByLabel("Chat");
		await chat.getByLabel("Message").fill("Hello");
		await chat.getByLabel("Message").press("Enter");
		await expect(chat.getByText("0.9s · $0.01")).toBeVisible();
		const shown = async () => {
			await expect(
				chat.getByRole("heading", { name: "Big heading" }),
			).toBeVisible();
			await expect(chat.locator("strong", { hasText: "bold" })).toBeVisible();
			await expect(
				chat.locator("pre", { hasText: "const answer = 42;" }),
			).toBeVisible();
		};
		await shown();
		const file = join(s.dir, ".werk", "chats", "main.jsonl");
		expect(existsSync(file)).toBe(true);
		const lines = readFileSync(file, "utf8")
			.split("\n")
			.filter(Boolean)
			.map(
				(l) =>
					JSON.parse(l) as {
						speaker: string;
						session: string;
						kind: string;
						text: string;
					},
			);
		const person = lines.find(
			(l) => l.speaker === "person" && l.text.includes("Hello"),
		);
		const agent = lines.find(
			(l) =>
				l.speaker === "agent" &&
				l.kind === "spoken" &&
				l.text.includes("Big heading"),
		);
		expect(person?.session).toBe("sess-1");
		expect(agent?.session).toBe("sess-1");

		await page.reload();
		await expect(chat.getByText("Hello")).toBeVisible();
		await shown();
	} finally {
		await s.stop();
		s.remove();
	}
});
