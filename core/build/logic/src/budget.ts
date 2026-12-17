/** The flag line before five tickets are green, in dollars (#build-budget-money). */
export const EARLY_FLAG_USD = 20
/** The flag line is this many times the median green ticket, and the stop line is this many (#build-budget-money, #build-budget-money-hard). */
export const FLAG_MULTIPLE = 3
export const STOP_MULTIPLE = 10
/** The median of the green tickets counts only from this many of them. */
export const MEDIAN_FROM = 5

export interface MoneyLines {
  flag: number
  stop: number
}

/** The median of a list of totals, or 0 for none. */
export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
}

/**
 * The two lines of a ticket's total cost, from the totals of the tickets that went green. From five green tickets on they are three and ten times the
 * median; before that the flag is the early line and the stop keeps the same ratio to it (#build-budget-money-hard-before-five-green-tickets).
 */
export function moneyLines(greenTotals: number[]): MoneyLines {
  if (greenTotals.length < MEDIAN_FROM) return { flag: EARLY_FLAG_USD, stop: (EARLY_FLAG_USD * STOP_MULTIPLE) / FLAG_MULTIPLE }
  const mid = median(greenTotals)
  return { flag: FLAG_MULTIPLE * mid, stop: STOP_MULTIPLE * mid }
}

export interface MoneyVerdict extends MoneyLines {
  /** The total is past the flag line: an over-budget event is due when the ticket has none yet. */
  flagged: boolean
  /** The total is past the stop line: the build ends with the reason money ceiling. */
  stopped: boolean
}

/** Where a ticket's total across its builds stands against the two lines. A total on a line has not crossed it. */
export function moneyVerdict(total: number, greenTotals: number[]): MoneyVerdict {
  const lines = moneyLines(greenTotals)
  return { ...lines, flagged: total > lines.flag, stopped: total > lines.stop }
}

/** Whether a run has spent its budget: the cost of its builds is past it (#build-run-budget). A run with no budget never has. */
export const budgetSpent = (budget: number | undefined, spent: number): boolean => budget !== undefined && spent > budget

/** Dollars as text, for the reasons and the digest. */
export const usd = (amount: number): string => `$${amount.toFixed(2)}`
