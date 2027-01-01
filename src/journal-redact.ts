/**
 * What the journal removes before it writes (#prin-log). Tool results can hold secrets, so
 * each known key form is cut out of every journal line and detail file. Pure.
 *
 * It removes known forms only. A password in free text stays, so the journal never leaves
 * the machine.
 */

const HIDDEN = '[redacted]'

const KEY_FORMS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{16,}/g,
  /sk-(?:proj-)?[A-Za-z0-9_-]{32,}/g,
  /gh[pousr]_[A-Za-z0-9]{30,}/g,
  /github_pat_[A-Za-z0-9_]{40,}/g,
  /(?:AKIA|ASIA)[0-9A-Z]{16}/g,
  /xox[abeoprs]-[A-Za-z0-9-]{10,}/g,
  /AIza[0-9A-Za-z_-]{35}/g,
  /ya29\.[0-9A-Za-z_-]{20,}/g,
  /(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}/g,
  /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
]

/** A form that keeps its first part, so a reader sees what was there. */
const PREFIXED: RegExp[] = [
  /(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/g,
  /(Basic\s+)[A-Za-z0-9+/=]{16,}/g,
  /(:\/\/[^/\s:@"']+:)[^/\s@"']+(?=@)/g,
  /([?&](?:token|key|secret|password|signature)=)[^&\s"']+/gi,
  /\b([A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY|APIKEY|PRIVATE_KEY)[A-Z0-9_]*=)["']?[^\s"']{8,}["']?/g,
]

/** A field whose name says it holds a secret. `tokens` is a count, so the name must end here. */
const SECRET_NAME = /(?:token|secret|password|passwd|api[_-]?key|authorization|cookie)$/i

/** Encoded bytes, such as an image in a tool result. A key form inside them is chance, and a
 *  cut would break the image. */
const isBase64 = (s: string) => s.length > 512 && /^[A-Za-z0-9+/]+={0,2}$/.test(s)

export function redact(text: string): string {
  if (isBase64(text)) return text
  let out = text
  for (const form of KEY_FORMS) out = out.replace(form, HIDDEN)
  for (const form of PREFIXED) out = out.replace(form, `$1${HIDDEN}`)
  return out
}

/** JSON with every secret removed. An error keeps its message and its stack. A value that
 *  refers to itself throws, and the journal counts that line as lost. */
export function redactedJson(value: unknown): string {
  const replace = (key: string, v: unknown): unknown => {
    if (typeof v === 'string') return v && SECRET_NAME.test(key) ? HIDDEN : redact(v)
    if (typeof v === 'bigint') return String(v)
    if (v instanceof Error) return { name: v.name, message: redact(v.message), stack: redact(v.stack ?? '') }
    return v
  }
  return JSON.stringify(value, replace) ?? 'null'
}
