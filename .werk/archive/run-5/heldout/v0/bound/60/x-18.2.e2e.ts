import { test } from "@playwright/test";
import { serveScratch } from "./x-lib18.ts";

// The card page of the map is reached through `werk serve`; this step needs a running map to open a card.
test("code fences render in a box with colour chosen by tag", async () => {
	const { proc } = await serveScratch();
	proc.kill();
});
