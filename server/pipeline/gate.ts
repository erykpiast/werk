// The gate that failed a red pass. See #ms-fail. Pure: a gate is data, and the cause of the fail is
// the failure class on the same pass record (#build-failure-record).

/** The gates that judged nothing have no cause: a silent session, a looping one, a broken step. */
export const CAUSELESS_GATES = ["silent", "looping", "broken"] as const;

export type Gate =
  | { kind: "check"; name: string; issues?: number }
  | { kind: "grader"; card: string }
  | { kind: "review"; area: string; severity: string }
  | { kind: "merge" }
  | { kind: (typeof CAUSELESS_GATES)[number] };

const KINDS = ["check", "grader", "review", "merge", ...CAUSELESS_GATES] as const;

const text = (value: unknown): boolean => typeof value === "string" && value !== "";

/** Why a value is no known gate, or undefined when it is one. */
export function gateError(value: unknown): string | undefined {
  const gate = value as Record<string, unknown> | null;
  const kind = gate?.kind;
  const known = `a red pass names its gate: ${KINDS.join(", ")}`;
  if (typeof kind !== "string" || !(KINDS as readonly string[]).includes(kind)) return known;
  if (kind === "check" && !text(gate?.name)) return "a check gate names the check";
  if (kind === "grader" && !text(gate?.card))
    return "a grader gate names the card of the failed line";
  if (kind === "review" && !(text(gate?.area) && text(gate?.severity))) {
    return "a review gate names the area and the severity of the finding";
  }
  return undefined;
}

/** The gate of a failure class that judged nothing, or undefined when the class names a judging gate. */
export function causelessGateOf(failureClass: string): Gate | undefined {
  if (failureClass === "silent") return { kind: "silent" };
  if (failureClass === "looping") return { kind: "looping" };
  if (failureClass === "dead") return { kind: "broken" };
  return undefined;
}
