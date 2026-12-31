// What an agent is told when it goes on in its session: after a cap or the end of the host stopped it, or when `finish_after` is up.
import type { AgentNode } from "../../types.ts"

/** Set on the job of an attempt that follows a stopped one. */
export type Resume = { doing?: string; /** The host went down under it. */ cut?: true }

const where = (resume: Resume) => (resume.doing ? ` The last thing it did: ${resume.doing}` : "")

/** For the same session: the task and what was done are already in it. */
export function goOnText(resume: Resume, node: AgentNode, contract: (schema: NonNullable<AgentNode["output"]>) => string): string {
  const said = `${resume.cut ? "You were cut off part way because the computer or OpenFlow stopped. It runs again now." : "You were stopped part way because the budget ran out. More has been granted now."}${where(resume)}\nGo on from there and finish the task. What you were doing may be half done: check before you do it again.`
  return node.output ? `${said}\n\n${contract(node.output)}` : said
}

/** For a new session, after the whole prompt: it knows nothing of the attempt before. */
export const againText = (resume: Resume): string =>
  `## An earlier attempt\n\nAn earlier attempt at this was ${resume.cut ? "cut off part way because the computer or OpenFlow stopped" : "stopped part way because the budget ran out"}.${where(resume)}\nWhat it did may be half done: look at what is there before you do it again.`

/** For the session whose call `finish_after` stopped. */
export function finishText(node: AgentNode, contract: (schema: NonNullable<AgentNode["output"]>) => string): string {
  const said = "Time for this step is nearly up. Use no more tools. Give your answer now, from what you have found so far, and say in it what you did not get to. What you were doing may be cut off half done: say that too."
  return node.output ? `${said}\n\n${contract(node.output)}` : said
}

/** `finish_after`: stops the call at work, once, so that its session can be asked for the answer. It counts from here. */
export function finishClock(ms: number | undefined, signal: AbortSignal) {
  let timer: NodeJS.Timeout | undefined
  let left = Math.min(ms ?? 0, 2 ** 31 - 1)
  let since = 0
  let held = 0
  let over = ms === undefined
  let told = false
  let atWork: { stop: AbortController; known: () => boolean; settle: () => Promise<void> } | undefined
  const fire = () => {
    over = true
    const now = atWork
    // With no session to go on in yet, the step just goes on.
    if (!now?.known()) return
    // A write that is under way is let end first.
    void now.settle().then(() => {
      if (atWork !== now) return
      told = true
      now.stop.abort()
    })
  }
  const arm = () => {
    since = performance.now()
    if (!over) timer = setTimeout(fire, Math.max(0, left))
  }
  arm()
  return {
    get told() { return told },
    /** Runs one call of the provider. Undefined when it was stopped to be told to finish. */
    async during<T>(known: () => boolean, settle: () => Promise<void>, work: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
      if (ms === undefined) return work(signal)
      const mine = { stop: new AbortController(), known, settle }
      atWork = mine
      try {
        return await work(AbortSignal.any([signal, mine.stop.signal]))
      } catch (e) {
        if (mine.stop.signal.aborted && !signal.aborted) return undefined
        throw e
      } finally { atWork = undefined }
    },
    /** A person being asked is not work, as for `timeout`. */
    async paused<T>(wait: () => Promise<T>): Promise<T> {
      if (!held++) {
        clearTimeout(timer)
        left -= performance.now() - since
      }
      try { return await wait() } finally { if (!--held) arm() }
    },
    done() { over = true; clearTimeout(timer) },
  }
}
