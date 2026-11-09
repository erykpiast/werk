// The cost of a session, read from the final result event of its stream. See #ms-cost.
import type { Cost } from "../pipeline/fold";

const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;

/** The cost that a result event reports, or undefined when the line is not one. */
export function costOfLine(line: string): Cost | undefined {
  let event: { type?: string; total_cost_usd?: unknown; usage?: Record<string, unknown> };
  try {
    event = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (event === null || typeof event !== "object" || event.type !== "result") return undefined;
  const usage = event.usage ?? {};
  return {
    usd: count(event.total_cost_usd),
    tokens: {
      input: count(usage.input_tokens),
      output: count(usage.output_tokens),
      cacheRead: count(usage.cache_read_input_tokens),
      cacheWrite: count(usage.cache_creation_input_tokens),
    },
  };
}

export const NO_COST: Cost = {
  usd: 0,
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};
