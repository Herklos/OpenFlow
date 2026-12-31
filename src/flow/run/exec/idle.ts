// `idle_timeout`: stops an attempt that has given no sign of life for this long.
import { fail, type Outcome } from "./outcome.ts"

export function idleGuard(ms: number | undefined, signal: AbortSignal) {
  const own = new AbortController()
  let timer: NodeJS.Timeout | undefined
  let fired = false
  let over = false
  let held = 0
  const touch = () => {
    if (ms === undefined || fired || over) return
    clearTimeout(timer)
    if (held) return
    timer = setTimeout(() => { fired = true; own.abort() }, Math.min(ms, 2 ** 31 - 1))
  }
  touch()
  return {
    /** Aborts when the attempt is cancelled, or goes quiet. */
    signal: ms === undefined ? signal : AbortSignal.any([signal, own.signal]),
    touch,
    /** Stops the clock until the returned function is called: a tool call, or a person being asked, is not silence. */
    hold() {
      held++
      clearTimeout(timer)
      let released = false
      return () => {
        if (released) return
        released = true
        held--
        touch()
      }
    },
    done() { over = true; clearTimeout(timer) },
    /** The outcome to report instead, when silence is what stopped it. */
    failed(outcome: Outcome): Outcome {
      if (!fired || signal.aborted) return outcome
      return { ...outcome, ...fail("idle", `no output for ${spoken(ms!)}, so the attempt was stopped (idle_timeout)`) }
    },
  }
}

export function spoken(ms: number): string {
  for (const [size, unit] of [[3_600_000, "h"], [60_000, "m"], [1000, "s"]] as const) if (ms >= size && ms % size === 0) return `${ms / size}${unit}`
  return `${ms}ms`
}
