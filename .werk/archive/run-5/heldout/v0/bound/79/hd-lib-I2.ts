import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmp } from "./hd-lib.ts";
import { createPipelineWriter } from "../src/pipelog/writer.ts";
export { createPipelineWriter };
export const cost = (usd: number) => ({ usd, tokens: { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 } });
export function logDir() {
	const d = join(tmp("hd-pl-"), ".werk");
	mkdirSync(d, { recursive: true });
	return { dir: d, log: join(d, "pipeline.jsonl") };
}
export const line = (o: unknown) => `${JSON.stringify(o)}\n`;
export { writeFileSync };
