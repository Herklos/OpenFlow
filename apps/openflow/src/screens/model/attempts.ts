// What a step is doing between and before its attempts, and what a failed one means. Pure.
import type { FlowNode, NodeError, NodeState } from "../../../../../src/flow/types.ts"
import { cutByCap } from "./waits.ts"

/** When a step that failed is tried again, and how many tries are left after that one. The engine waits longer each time, and an attempt that was interrupted does not count. */
export function nextTry(node: FlowNode, state: NodeState): { at: number; n: number; left: number } | undefined {
  const last = state.attempts[state.attempts.length - 1]
  if (state.status !== "retrying" || !last?.ended_at || node.for_each) return
  const failures = state.attempts.filter((a) => a.status === "failed" && !cutByCap(a.error?.code) && (!state.started_at || a.started_at >= state.started_at)).length
  const wait = Math.max(node.retry.delay_ms * node.retry.backoff ** Math.max(0, failures - 1), last.error?.retry_after_ms ?? 0)
  return { at: Date.parse(last.ended_at) + wait, n: last.n + 1, left: Math.max(0, node.retry.max - failures) }
}

export type Help = { say: string; href?: string; link?: string }

const PROVIDERS = { href: "/settings?section=providers", link: "See the providers" }

/** What a failure of a model call means and where to go. Undefined for errors that say it all themselves. */
export function errorHelp(error: NodeError, flow: string): Help | undefined {
  const edit = { href: `/flow?name=${encodeURIComponent(flow)}`, link: "Open the flow" }
  const known: Record<string, Help> = {
    auth: { say: "The provider did not accept the sign-in of this machine.", ...PROVIDERS },
    quota: { say: "The provider takes no more calls for now: a limit was reached, or the account has no credit left.", ...PROVIDERS },
    provider_suspended: { say: "This provider stopped working earlier, and runs leave it alone until you have seen to it.", ...PROVIDERS },
    model_unavailable: { say: "The provider does not offer this model to you. Pick another one in the step.", ...edit },
    provider_error: { say: "The provider was overloaded or had a fault of its own. It often works a little later." },
    opencode_unreachable: { say: "opencode, which makes the calls, did not answer. Run openflow doctor to see why." },
    invalid_output: { say: "The model answered, but not in the form this step asks for. A stronger model or a simpler form helps.", ...edit },
    idle: { say: "The model gave no sign of life for longer than this step allows." },
    no_reply: { say: "The model ended without an answer." },
    same_family: { say: "This step must use a model of another maker than the step it checks.", ...edit },
    same_model: { say: "This step must use another model than the step it checks. The same model does not count, also not through another gateway or with more thinking.", ...edit },
    over_budget: { say: "It was stopped on its way, because it reached a spending cap. Nothing went wrong, and what it had done is kept.", href: "/settings?section=spending", link: "See the spending" },
    budget: { say: "A spending limit was reached.", href: "/settings?section=spending", link: "See the spending" },
  }
  return Object.hasOwn(known, error.code) ? known[error.code] : undefined
}
