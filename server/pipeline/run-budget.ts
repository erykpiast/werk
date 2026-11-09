// The budget of a run: whether it may start another build. See #build-run-budget.
// Pure: the loop reads the costs of its finished builds and this module compares them.

/** The dollars of the builds that finished, from the cost of each step of a build. */
export function spentOnFinished(
  steps: { run: string; cost?: { usd: number } }[],
  finished: ReadonlySet<string>,
): number {
  let total = 0;
  for (const step of steps) {
    if (finished.has(step.run)) total += step.cost?.usd ?? 0;
  }
  return total;
}

/** A run with a budget starts no build once the finished builds cost more than it. A run with no budget never does. */
export function budgetSpent(spent: number, budget: number | undefined): boolean {
  return budget !== undefined && spent > budget;
}

/** The words that name the budget as the reason a run ended. */
export function budgetReason(spent: number, budget: number): string {
  return `budget: the finished builds cost $${spent.toFixed(2)}, over the budget of $${budget.toFixed(2)}`;
}

/** The budget flag's value: a positive number of dollars, or undefined when it is not one. */
export function parseBudget(text: string): number | undefined {
  const n = Number(text);
  return text.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : undefined;
}
