// Helpers for the pipeline-log steps: the product's own writer and reader, driven as a build stage drives them.
import { join } from "node:path";
import { createPipelineWriter, pipelineLogPath } from "../../src/pipelog/writer.ts";
import type { Proj } from "./lib.ts";

export const cost = (usd: number) => ({ usd, tokens: { input: 10, output: 20, cacheRead: 30, cacheWrite: 40 } });
export const logOf = (p: Proj) => pipelineLogPath(join(p.dir, ".werk", "log.jsonl"));
export const writerOf = (p: Proj) => createPipelineWriter(logOf(p));
