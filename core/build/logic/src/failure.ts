/** How much of a failure a builder pass gets: the end of the output, where the failure shows (#build-stateless). */
export const FAILURE_LIMIT = 4000

/** The last `limit` characters of a failure, with a line that says the front was cut. */
export function cutFailure(text: string, limit: number = FAILURE_LIMIT): string {
  if (text.length <= limit) return text
  return `[the first ${text.length - limit} characters are cut]\n${text.slice(text.length - limit)}`
}

/** A failure as the next pass reads it: the step that failed, then the end of its output cut to the limit. */
export const failureText = (step: string, output: string): string => `${step} failed:\n${cutFailure(output.trimEnd())}`
