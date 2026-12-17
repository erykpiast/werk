import type { HarnessEffort } from '@werk/harness-port'

/** The model that runs the chat and, for Sonnet, the advisor that it consults (#chat-model). Exact ids, never aliases. */
export const SONNET_MODEL = 'claude-sonnet-5-5[1m]'
export const OPUS_MODEL = 'claude-opus-5-5'

/** The efforts of the selector, lowest first (#chat-effort). */
export const EFFORTS: readonly HarnessEffort[] = ['low', 'medium', 'high', 'xhigh', 'max']

export const EFFORT_LABELS: Record<HarnessEffort, string> = { low: 'low', medium: 'medium', high: 'high', xhigh: 'extra high', max: 'max' }

export interface ModelChoice {
  key: 'sonnet' | 'opus'
  label: string
  /** The label where little room is left. */
  short: string
  model: string
  /** The advisor model, or null when the choice runs with none. */
  advisor: string | null
  /** The effort that a conversation on this choice starts at. */
  effort: HarnessEffort
}

/** The two choices of the model selector. The first is the default. */
export const MODEL_CHOICES: readonly ModelChoice[] = [
  { key: 'sonnet', label: 'Sonnet + Opus advisor', short: 'Sonnet', model: SONNET_MODEL, advisor: OPUS_MODEL, effort: 'high' },
  { key: 'opus', label: 'Opus', short: 'Opus', model: OPUS_MODEL, advisor: null, effort: 'medium' },
]

/** The choice that a pair of model and advisor names, or undefined for any other pair: the server refuses it. */
export const choiceOf = (model: unknown, advisor: unknown): ModelChoice | undefined =>
  MODEL_CHOICES.find((choice) => choice.model === model && choice.advisor === (advisor ?? null))

export const isEffort = (value: unknown): value is HarnessEffort => EFFORTS.includes(value as HarnessEffort)

/** What a conversation keeps beside its session (#chat-model-persist, #chat-context-pie-reload). */
export interface ChatSettings {
  model: string
  advisor: string | null
  effort: HarnessEffort
  /** The tokens in use by the latest model call. */
  fill: number
  /** The context window in tokens, as the last turn reported it, or the model's size before that. */
  window: number
  /** The number of chat log lines before the shown chat starts. */
  clearFrom: number
}

/** The window before a turn reports it: a million tokens for a model marked as a million-token model, two hundred thousand for any other. */
export const startWindow = (model: string): number => (model.endsWith('[1m]') ? 1_000_000 : 200_000)

/** A new conversation: the default model at its own effort, and an empty pie. */
export function defaultSettings(choice: ModelChoice = MODEL_CHOICES[0] as ModelChoice): ChatSettings {
  return { model: choice.model, advisor: choice.advisor, effort: choice.effort, fill: 0, window: startWindow(choice.model), clearFrom: 0 }
}

/** The settings after a switch to a choice: its own start effort and window, and the fill as it was. */
export const switchedSettings = (settings: ChatSettings, choice: ModelChoice): ChatSettings => ({
  ...settings,
  model: choice.model,
  advisor: choice.advisor,
  effort: choice.effort,
  window: startWindow(choice.model),
})

const count = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback

/** The settings that a file holds. A missing or broken file, or a pair that is not a choice, gives the default (#chat-model-persist). */
export function parseSettings(fileText: string | undefined): ChatSettings {
  let data: unknown
  try {
    data = JSON.parse(fileText ?? '')
  } catch {
    return defaultSettings()
  }
  if (data === null || typeof data !== 'object') return defaultSettings()
  const stored = data as Record<string, unknown>
  const choice = choiceOf(stored.model, stored.advisor)
  if (!choice) return defaultSettings()
  const window = count(stored.window, 0)
  return {
    model: choice.model,
    advisor: choice.advisor,
    effort: isEffort(stored.effort) ? stored.effort : choice.effort,
    fill: count(stored.fill, 0),
    window: window > 0 ? window : startWindow(choice.model),
    clearFrom: count(stored.clearFrom, 0),
  }
}

export const serializeSettings = (settings: ChatSettings): string => `${JSON.stringify(settings, null, 2)}\n`

/** The window that a turn's result reports for the conversation's own model, never the advisor's. The result names each model, with or without the million-token mark. */
export function windowFor(model: string, windows: Record<string, number> | undefined): number | undefined {
  if (!windows) return undefined
  const bare = (id: string) => id.replace(/\[1m\]$/, '')
  const key = Object.keys(windows).find((id) => id === model) ?? Object.keys(windows).find((id) => bare(id) === bare(model))
  const found = key === undefined ? undefined : windows[key]
  return typeof found === 'number' && found > 0 ? found : undefined
}

/** How full the context is, from 0 to 1. */
export const fillFraction = (fill: number, window: number): number => (window <= 0 ? 0 : Math.min(1, Math.max(0, fill / window)))

export type FillBand = 'blue' | 'yellow' | 'red'

/** The colour of the pie: blue under a third, yellow from a third, red from two thirds (#chat-context-pie). */
export const fillBand = (fraction: number): FillBand => (fraction >= 2 / 3 ? 'red' : fraction >= 1 / 3 ? 'yellow' : 'blue')

/** The number of lines of a chat log file, counted as the reader counts them: a blank line is no line. */
export const countLines = (fileText: string): number => fileText.split('\n').filter((line) => line.trim() !== '').length
