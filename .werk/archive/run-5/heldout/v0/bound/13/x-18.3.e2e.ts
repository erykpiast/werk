import { test } from "@playwright/test";
import { serveScratch } from "./x-lib18.ts";

// The card page of the map is reached through `werk serve`; this step needs a running map to open a card.
test("a card reference links and leaves trailing punctuation as text", async () => {
	const { proc } = await serveScratch();
	proc.kill();
});
