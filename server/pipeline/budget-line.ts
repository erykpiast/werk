// The money lines of a ticket: the flag line and the stop line, from what green tickets cost.
// See #build-budget-money and #build-budget-money-hard. Pure: the build reads the board and the
// pipeline log, and the run budget and the digest read the same lines.

/** Green tickets needed before the median stands in for the early line. */
export const GREEN_NEEDED = 5;

export type BudgetSettings = {
  /** The flag line is this many times the median green ticket. */
  softMultiple: number;
  /** The stop line is this many times the median green ticket. */
  hardMultiple: number;
  /** The flag line in dollars until the board holds enough green tickets. */
  earlyLine: number;
};

export const DEFAULT_BUDGET: BudgetSettings = { softMultiple: 3, hardMultiple: 10, earlyLine: 20 };

export type Env = Record<string, string | undefined>;

function positive(text: string | undefined, fallback: number): number {
  if (text === undefined || text.trim() === "") return fallback;
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** The settings of a project: names with the project's prefix. See #how-env-prefix. */
export function budgetSettings(env: Env): BudgetSettings {
  return {
    softMultiple: positive(env.WERK_BUDGET_FLAG_MULTIPLE, DEFAULT_BUDGET.softMultiple),
    hardMultiple: positive(env.WERK_BUDGET_STOP_MULTIPLE, DEFAULT_BUDGET.hardMultiple),
    earlyLine: positive(env.WERK_BUDGET_EARLY_LINE, DEFAULT_BUDGET.earlyLine),
  };
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

export type BudgetLines = {
  /** The median total of the green tickets; absent before there are enough of them. */
  median?: number;
  /** A ticket whose total is over this is flagged. */
  flag: number;
  /** A ticket whose total is over this stops. */
  stop: number;
};

/**
 * The two lines, from the total cost of each green ticket. Before five green tickets the flag line is
 * the early line, and the stop line keeps the ratio of the two multiples to it.
 */
export function budgetLines(
  greenTotals: number[],
  settings: BudgetSettings = DEFAULT_BUDGET,
): BudgetLines {
  if (greenTotals.length < GREEN_NEEDED) {
    return {
      flag: settings.earlyLine,
      stop: (settings.earlyLine * settings.hardMultiple) / settings.softMultiple,
    };
  }
  const mid = median(greenTotals);
  return {
    median: mid,
    flag: mid * settings.softMultiple,
    stop: mid * settings.hardMultiple,
  };
}

/** Where a total stands against the lines. A total on a line is not over it. */
export function standingOfCost(total: number, lines: BudgetLines): "within" | "flag" | "stop" {
  if (total > lines.stop) return "stop";
  return total > lines.flag ? "flag" : "within";
}

/** What each ticket's builds cost: the dollars of every step whose run is one of its builds. */
export function ticketTotals(
  steps: { run: string; cost?: { usd: number } }[],
  builds: Record<string, { ticket: string }>,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const step of steps) {
    const ticket = builds[step.run]?.ticket;
    if (ticket === undefined) continue;
    totals.set(ticket, (totals.get(ticket) ?? 0) + (step.cost?.usd ?? 0));
  }
  return totals;
}
