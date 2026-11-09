// The words that start a ticket's reason in a column, so a loop can tell why a ticket waits.
// See #build-stuck-park, #build-column-live and #plan-ticket-checks.

/** A blocked ticket whose blockers are not all merged yet. The merge loop releases it when they are. */
export const WAITS_PREFIX = "waits on";

/** A ticket parked in blocked because its build ended red at its cap, or broke. */
export const STUCK_PREFIX = "stuck:";

/** A ticket that a loop that stopped moved back to ready; the next run builds it first. */
export const STOP_PREFIX = "run stopped:";
