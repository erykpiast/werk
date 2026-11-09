// A failed ticket check: the ticket, the check and the field. See #plan-ticket-checks.

export type Failure = {
  /** The ticket file name, or the names of the tickets on a cycle, or "set" for a failure of the whole set. */
  ticket: string;
  check: string;
  field: string;
  detail: string;
};

/** The one printed line of a failure. */
export function formatFailure(f: Failure): string {
  return `${f.ticket}: ${f.check}: ${f.field}: ${f.detail}`;
}
