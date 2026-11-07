// The pure side of the context pie and the model selectors of the chat header row. See
// #chat-context-pie, #chat-model and #chat-effort.
import {
  CHOICES,
  type ChatSettings,
  defaultChatSettings,
  fraction,
  isEffort,
  OPUS,
  type PieColor,
  pairOf,
  pieColor,
} from "../server/chat/model";

export const PIE_COLORS: Record<PieColor, string> = {
  blue: "var(--pie-blue)",
  yellow: "var(--pie-yellow)",
  red: "var(--pie-red)",
};

export type Pie = { percent: number; color: PieColor; background: string };

/** The whole percent, the colour and the drawing of a fill. */
export function pieOf(fill: Pick<ChatSettings, "used" | "window">): Pie {
  const share = fraction(fill);
  const color = pieColor(share);
  const degrees = Math.round(share * 360);
  return {
    percent: Math.round(share * 100),
    color,
    background: `conic-gradient(${PIE_COLORS[color]} ${degrees}deg, var(--pie-track) 0deg)`,
  };
}

/** The settings of a read or of a live event, or undefined when they are not whole. */
export function parseSettings(data: unknown): ChatSettings | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const value = data as Record<string, unknown>;
  const pair = pairOf(value.model, value.advisor === "" ? undefined : value.advisor);
  if (!pair || !isEffort(value.effort)) return undefined;
  const used = Number(value.used);
  const window = Number(value.window);
  if (!(used >= 0) || !(window > 0)) return undefined;
  return { ...pair, effort: value.effort, used, window };
}

/** Before the first read the pane shows the defaults. */
export const INITIAL_SETTINGS: ChatSettings = defaultChatSettings();

/** The choice that a conversation's model is on. */
export function choiceOf(settings: Pick<ChatSettings, "model">): (typeof CHOICES)[number]["id"] {
  return settings.model === OPUS ? "opus" : "sonnet-advisor";
}

/** The model and advisor that a choice sends. */
export function requestOf(id: string): { model: string; advisor: string } | undefined {
  const choice = CHOICES.find((candidate) => candidate.id === id);
  return choice && { model: choice.model, advisor: choice.advisor };
}
