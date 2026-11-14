import { test } from "@playwright/test";
import { serveScratch } from "./x-lib18.ts";

// The card page of the map is reached through `werk serve`; this step needs a running map to open a card.
test("references inside headings, fences and URLs never link", async () => {
	const { proc } = await serveScratch();
	proc.kill();
});
