// Why a step or a run that is due has not started, and what a spending cap did to it. Pure.
import type { Held, NodeState, RunState } from "../../../../../src/flow/types.ts"

/** Why it has not started. One that a paused run holds is drawn as paused, and waits for nothing else. */
export const waitOf = (state: NodeState | RunState): Held | undefined => (state.held?.why === "paused" ? undefined : state.held)

const SPENDING = { href: "/settings?section=spending", link: "See the spending" }

export type WaitText = { say: string; href?: string; link?: string }

/** `all`, or a kind and a name such as `flow:build`. */
const capName = (level: string | undefined): string => {
  const [kind, name] = (level ?? "").split(/:(.*)/s)
  return !kind ? "" : kind === "all" || !name ? " of everything" : ` of the ${kind} ${name}`
}

/** One sentence for a person, and where to go when there is something to do. An engine that gives no reason gets the general sentence. */
export function waitText(wait: Held | undefined, what: "step" | "run" = "step"): WaitText {
  const name = wait?.for
  switch (wait?.why) {
    case "slots": return { say: `It starts when another step ends: all the places for steps${name ? ` (${name})` : ""} are taken, by this run and others.` }
    case "flow_slots": return { say: `It starts when another step of this run ends: the flow does ${name ? `${name} at a time` : "only so many at a time"}.` }
    case "cap": return { say: `It starts when a step at work ends and leaves room under the daily cap${capName(name)}.`, ...SPENDING }
    case "provider": return { say: `It waits for ${name ?? "a provider"}, which stopped working. It goes on once that is seen to.`, href: "/settings?section=providers", link: "See the providers" }
    case "runs": return { say: `It starts when another run ends: only ${name ?? "so many"} can go on at once.` }
    default: return what === "run" ? { say: "It starts when there is a place for it." } : { say: "It waits to start: other steps are at work, or a daily spending cap has no room for one more beside them." }
  }
}

/** An attempt that a cap stopped on its way is no failure: nothing went wrong, and it can go on from where it was. */
export const cutByCap = (code: string | undefined): boolean => code === "over_budget"
