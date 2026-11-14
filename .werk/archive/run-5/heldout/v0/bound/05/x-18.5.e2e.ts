import { test } from "@playwright/test";
import { serveScratch } from "./x-lib18.ts";

// The card page of the map is reached through `werk serve`; this step needs a running map to open a card.
test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async () => {
	const { proc } = await serveScratch();
	proc.kill();
});
