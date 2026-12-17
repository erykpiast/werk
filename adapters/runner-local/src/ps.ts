export interface PsRow {
  pid: number
  ppid: number
  cpuMs: number
}

/** The CPU time that `ps` prints: `[[dd-]hh:]mm:ss[.cc]`. */
export function parseCpuTime(text: string): number | undefined {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(text)
  if (!match) return undefined
  const [, days, hours, minutes, seconds] = match
  return Math.round((Number(days ?? 0) * 86400 + Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000)
}

/** The rows of `ps -A -o pid=,ppid=,time=`. A line that does not read is left out. */
export function parsePs(text: string): PsRow[] {
  const rows: PsRow[] = []
  for (const line of text.split('\n')) {
    const [pid, ppid, time] = line.trim().split(/\s+/)
    const cpuMs = time === undefined ? undefined : parseCpuTime(time)
    if (cpuMs === undefined || !/^\d+$/.test(pid ?? '') || !/^\d+$/.test(ppid ?? '')) continue
    rows.push({ pid: Number(pid), ppid: Number(ppid), cpuMs })
  }
  return rows
}

/** Every process below `root`, at any depth, and never `root` itself. */
export function descendants(rows: PsRow[], root: number): PsRow[] {
  const found: PsRow[] = []
  const seen = new Set([root])
  for (let grew = true; grew; ) {
    grew = false
    for (const row of rows)
      if (!seen.has(row.pid) && seen.has(row.ppid)) {
        seen.add(row.pid)
        found.push(row)
        grew = true
      }
  }
  return found
}
