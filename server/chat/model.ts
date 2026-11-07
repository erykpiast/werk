// The models of the chat, their efforts and the context fill. See #chat-model, #chat-effort,
// #chat-context-pie and #chat-model-persist.

export const SONNET = "claude-sonnet-5-5[1m]";
export const OPUS = "claude-opus-5-5";

/** The efforts, lowest first. The id is what Claude Code takes. */
export const EFFORTS = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "xhigh", label: "Extra high" },
  { id: "max", label: "Max" },
] as const;

/** The two choices of the selector: Sonnet with the Opus advisor, or Opus alone (no advisor). */
export const CHOICES = [
  { id: "sonnet-advisor", label: "Sonnet + Opus advisor", model: SONNET, advisor: OPUS },
  { id: "opus", label: "Opus", model: OPUS, advisor: "" },
] as const;

export type Settings = { model: string; advisor: string; effort: string };

/** The context in use over the window, in tokens. */
export type Fill = { used: number; window: number };

/** What a conversation keeps and a read returns: the launch settings and the context fill. */
export type ChatSettings = Settings & Fill;

const WINDOW_MILLION = 1_000_000;
const WINDOW_SMALL = 200_000;

/** The window of a model before a turn reports it: a million-token model counts a million. */
export function defaultWindow(model: string): number {
  return model.endsWith("[1m]") ? WINDOW_MILLION : WINDOW_SMALL;
}

/** The effort a model starts at: high on Sonnet with the advisor, medium on Opus. */
export function startEffort(model: string): string {
  return model === OPUS ? "medium" : "high";
}

export function isEffort(value: unknown): value is string {
  return EFFORTS.some((effort) => effort.id === value);
}

/**
 * The pair of a request, or undefined when it is not one of the two choices. A missing advisor
 * means the model's own choice; Opus alone also takes the Opus id as its advisor.
 */
export function pairOf(
  model: unknown,
  advisor: unknown,
): { model: string; advisor: string } | undefined {
  if (model === SONNET && (advisor === undefined || advisor === OPUS)) {
    return { model: SONNET, advisor: OPUS };
  }
  if (model === OPUS && (advisor === undefined || advisor === "" || advisor === OPUS)) {
    return { model: OPUS, advisor: "" };
  }
  return undefined;
}

export const DEFAULT_SETTINGS: Settings = { model: SONNET, advisor: OPUS, effort: "high" };

export function defaultChatSettings(): ChatSettings {
  return { ...DEFAULT_SETTINGS, used: 0, window: defaultWindow(DEFAULT_SETTINGS.model) };
}

/** The share of the window in use, from 0 to 1. */
export function fraction(fill: Fill): number {
  if (!(fill.window > 0)) return 0;
  return Math.min(1, Math.max(0, fill.used / fill.window));
}

export type PieColor = "blue" | "yellow" | "red";

/** Blue under a third, yellow from a third, red from two thirds. */
export function pieColor(share: number): PieColor {
  if (share >= 2 / 3) return "red";
  if (share >= 1 / 3) return "yellow";
  return "blue";
}

/** The sum of the four token counts of one model call. A missing count is zero. */
export function callTokens(usage: Record<string, unknown>): number {
  let sum = 0;
  for (const key of [
    "input_tokens",
    "output_tokens",
    "cache_read_input_tokens",
    "cache_creation_input_tokens",
  ]) {
    const value = usage[key];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) sum += value;
  }
  return sum;
}
