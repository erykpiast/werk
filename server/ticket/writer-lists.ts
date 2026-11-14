// Reads the two JSON lists a plan writer returns. See #plan-answers and #plan-stage.

export type Answer = { id: string; title: string; why: string; body: string };
export type Dropped = { ticket: number; reason: string };

export type ListResult<T> = { entries: T[]; error?: undefined } | { entries: []; error: string };

const ANSWER_FIELDS = ["id", "title", "why", "body"] as const;

/** Reads the JSON text of a list: `undefined` text means the file is missing. */
function readArray(
  text: string | undefined,
  what: string,
): { items: unknown[] } | { error: string } {
  if (text === undefined) return { error: `The ${what} list file is missing.` };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: `The ${what} list is not valid JSON.` };
  }
  if (!Array.isArray(value)) return { error: `The ${what} list is not an array.` };
  return { items: value };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The answer list: an array of objects with a non-empty id, title, why and body. */
export function parseAnswers(text: string | undefined): ListResult<Answer> {
  const read = readArray(text, "answer");
  if ("error" in read) return { entries: [], error: read.error };
  const entries: Answer[] = [];
  for (const [index, item] of read.items.entries()) {
    const position = `Answer entry ${index + 1}`;
    if (!isObject(item)) return { entries: [], error: `${position} is not an object.` };
    for (const field of ANSWER_FIELDS) {
      const value = item[field];
      if (value === undefined) return { entries: [], error: `${position} has no ${field}.` };
      if (typeof value !== "string" || value.trim() === "") {
        return { entries: [], error: `${position} has a ${field} that is not non-empty text.` };
      }
    }
    entries.push({
      id: item.id as string,
      title: item.title as string,
      why: item.why as string,
      body: item.body as string,
    });
  }
  return { entries };
}

/** The dropped list: an array of objects with a whole ticket number and a non-empty reason. */
export function parseDropped(text: string | undefined): ListResult<Dropped> {
  const read = readArray(text, "dropped");
  if ("error" in read) return { entries: [], error: read.error };
  const entries: Dropped[] = [];
  for (const [index, item] of read.items.entries()) {
    const position = `Dropped entry ${index + 1}`;
    if (!isObject(item)) return { entries: [], error: `${position} is not an object.` };
    const { ticket, reason } = item;
    if (ticket === undefined) return { entries: [], error: `${position} has no ticket.` };
    if (typeof ticket !== "number" || !Number.isInteger(ticket)) {
      return { entries: [], error: `${position} has a ticket that is not a whole number.` };
    }
    if (reason === undefined) return { entries: [], error: `${position} has no reason.` };
    if (typeof reason !== "string" || reason.trim() === "") {
      return { entries: [], error: `${position} has a reason that is not non-empty text.` };
    }
    entries.push({ ticket, reason });
  }
  return { entries };
}
