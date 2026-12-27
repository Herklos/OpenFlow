// Which attempts at work to stop when what they have used takes a cap over its figure. Nothing here reads a file.

export type Worker = { key: string; started: string; cost: number; tokens: number; /** A stop is on its way: what it used counts as spent. */ stopping: boolean; /** `on_over: finish`. */ finish: boolean }

export type Gauge<W extends Worker> = {
  measure: "cost" | "tokens"
  figure: number
  /** What ended attempts used, as this one is counted: a grant by hand is its own run's. */
  spent(worker: W): number
  members: W[]
  why(total: number): string
}

export type Over<W extends Worker> = { worker: W; why: string; gauge: Gauge<W> }

/** The latest started first, and no more than it takes for the rest to be within every figure. */
export function choose<W extends Worker>(gauges: Gauge<W>[]): Over<W>[] {
  const out = new Map<string, Over<W>>()
  for (const gauge of gauges) {
    const left = gauge.members.filter((w) => !out.has(w.key))
    let rest = left.reduce((sum, w) => sum + w[gauge.measure], 0)
    const latest = left.filter((w) => !w.stopping && !w.finish && w[gauge.measure] > 0).sort((a, b) => b.started.localeCompare(a.started) || b.key.localeCompare(a.key))
    for (const worker of latest) {
      const total = gauge.spent(worker) + rest
      // A cent of a cent, so that a sum of fractions that is exactly the figure is not over it.
      if (total <= gauge.figure + 1e-9) continue
      out.set(worker.key, { worker, why: gauge.why(total), gauge })
      rest -= worker[gauge.measure]
    }
  }
  return [...out.values()]
}
