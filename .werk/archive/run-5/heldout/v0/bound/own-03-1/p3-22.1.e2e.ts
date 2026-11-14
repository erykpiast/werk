import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { chatScript, textReply } from "../tests/support/chat-script.ts";
import { boot } from "./p3-lib.ts";

const messages = (scriptPath: string): string[] =>
	readFileSync(`${scriptPath}.launches.jsonl`, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l) as { kind: string; message?: unknown })
		.filter((r) => r.kind === "message")
		.map((r) => JSON.stringify(r.message));

test("the first message carries the whole open card and the second carries a reminder", async ({
	page,
}) => {
	const s = await boot({
		script: chatScript(
			textReply("First reply."),
			textReply("Second reply.", { id: "m2" }),
		),
		setup: ({ werk }) => {
			werk(
				"add",
				"retry",
				"--title",
				"Checkout retries",
				"--why",
				"Payments fail at night.",
				"--who",
				"me",
			);
			werk("accept", "retry", "--actor", "you");
		},
	});
	try {
		await page.goto(`${s.url}/p/${s.name}/map/retry`);
		const chat = page.getByLabel("Chat");
		const box = chat.getByLabel("Message");
		await box.fill("Make it three tries");
		await box.press("Enter");
		await expect(chat.getByText("First reply.")).toBeVisible();
		await expect(chat.getByText("0.9s · $0.01")).toBeVisible();
		const [first] = messages(s.scriptPath as string);
		expect(first).toContain("the map is now at #retry — Checkout retries");
		expect(first).toContain("kind: card");
		expect(first).toContain("status: open");
		expect(first).toContain("who: me");
		expect(first).toContain("why: Payments fail at night.");
		expect(first).toContain("Make it three tries");
		// The card block comes before the person's words.
		expect(first.indexOf("why: Payments")).toBeLessThan(
			first.indexOf("Make it three tries"),
		);

		await box.fill("And log each try");
		await box.press("Enter");
		await expect(chat.getByText("Second reply.")).toBeVisible();
		const second = messages(s.scriptPath as string)[1] as string;
		expect(second).toContain("#retry");
		expect(second).toContain("Checkout retries");
		expect(second).toContain("And log each try");
		expect(second).not.toContain("Payments fail at night.");
		expect(second).not.toContain("why:");
	} finally {
		await s.stop();
		s.remove();
	}
});
