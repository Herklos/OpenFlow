// The attempts of a step: what each used, why it failed in plain words, and when the next one comes.
import type { FlowNode, NodeError, NodeState } from "../../../../../src/flow/types.ts"
import { duration, elapsed, plural } from "../../model/format.ts"
import { errorText } from "../../model/node-text.ts"
import { Status } from "../../ui/status"
import { Text, TextLink } from "../../ui/text"
import { errorHelp, nextTry } from "../model/attempts.ts"
import { cutByCap } from "../model/waits.ts"
import { isUnpriced, shortCount, spentText, tokensOf } from "../model/spent.ts"

/** The error of a step. What it means comes first, and what the service said comes under it. */
export function Trouble({ error, flow }: { error: NodeError; flow: string }) {
  const help = errorHelp(error, flow)
  const cut = cutByCap(error.code)
  return (
    <section>
      <h3>{cut ? "Stopped at a cap" : "Error"}</h3>
      {help ? <Text size={13} tone={cut ? undefined : "failed"}>{help.say}</Text> : null}
      <Text size={13} tone={help ? "ink2" : "failed"}>{errorText(error)}</Text>
      {help?.href ? <Text size={13}><TextLink href={help.href}>{help.link}</TextLink></Text> : null}
      <Text size={12} tone="ink2" mono>{error.code}</Text>
    </section>
  )
}

export function Attempts({ node, state, flow, now, past }: { node: FlowNode; state: NodeState; flow: string; now: number; past: boolean }) {
  const next = past ? undefined : nextTry(node, state)
  const models = new Set(state.attempts.map((a) => a.model))
  return (
    <section>
      <h3>Attempts</h3>
      <ul className="of-attempts">
        {state.attempts.map((a, i) => {
          const tokens = tokensOf(a.usage)
          const facts = [elapsed(a.started_at, a.ended_at, now), a.exit_code === undefined ? "" : `exit ${a.exit_code}`, tokens ? `${shortCount(tokens)} tokens` : "", tokens && !isUnpriced(a.usage) ? spentText(a.usage!.cost_usd ?? 0) : ""]
          // The error of the last one is told above the list.
          const last = i === state.attempts.length - 1
          const told = a.error && !(state.error && last) && (last || !cutByCap(a.error.code))
          return (
            <li key={i}>
              <span>Attempt {a.n}</span>
              {cutByCap(a.error?.code) ? <Status status="paused" label="Stopped at a cap" /> : <Status status={a.status} />}
              <span className="time">{facts.filter(Boolean).join(", ")}</span>
              {models.size > 1 && a.model && !a.model_unused ? <span className="why">{a.model}</span> : null}
              {told ? <span className="why">{errorHelp(a.error!, flow)?.say ?? a.error!.message}</span> : null}
            </li>
          )
        })}
      </ul>
      {next ? <Text size={13}>{next.at > now ? `Tries again in ${duration(next.at - now + 999)}` : "Tries again now"}, attempt {next.n}. {next.left ? `${plural(next.left, "more try", "more tries")} after that.` : "It is the last one."}</Text> : null}
    </section>
  )
}
