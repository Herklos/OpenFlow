import { Link } from "expo-router"
import type { FlowSummary } from "../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../api/live.tsx"
import { useFlowDefs, useRunStates } from "../../api/use-graphs.ts"
import { useNow } from "../../api/use-now.ts"
import { Strip } from "../../graph/strip"
import { costOf, costSentence, costText, durationOf, durationSentence, durationText } from "../../data/cost.ts"
import { ago, plural } from "../../model/format.ts"
import { useShell } from "../../shell/context.ts"
import { Button } from "../../ui/button"
import { Status } from "../../ui/status"

export function FlowRows({ flows }: { flows: FlowSummary[] }) {
  const { blocked } = useFlow()
  const shell = useShell()
  const now = useNow()
  const defs = useFlowDefs(flows.map((f) => f.name))
  // The strip of a flow is drawn as its last run left it.
  const states = useRunStates(flows.flatMap((f) => (f.last ? [f.last] : [])))
  return (
    <ul className="of-list">
      {flows.map((item) => {
        const def = defs[item.name]
        const last = item.last ? states[item.last.id] : undefined
        const errors = item.problems.filter((p) => p.severity === "error").length
        const cost = costOf(item)
        const took = durationOf(item)
        const why = !item.valid ? "Fix the errors in this flow first." : blocked
        return (
          <li key={item.name} className="of-flow">
            <span className="drawing">{def ? <Strip def={def} run={last} width={220} /> : null}</span>
            <span className="name">
              <Link href={`/flow?name=${encodeURIComponent(item.name)}`} className="title">{item.title ?? item.name}</Link>
              <span className="sub">{item.description ?? (item.valid ? plural(item.nodes, "step") : "This file cannot run yet.")}</span>
              {cost ? <span className="sub" title={costSentence(cost)}>{costText(cost)}</span> : null}
              {took ? <span className="sub" title={durationSentence(took)}>{durationText(took)}</span> : null}
            </span>
            <span className="last">
              {errors ? <Link href={`/flow?name=${encodeURIComponent(item.name)}`} className="of-status st-failed s13">{plural(errors, "error")} in the file</Link>
                : item.last ? (
                  <Link href={`/run?id=${encodeURIComponent(item.last.id)}`} className="run">
                    <Status status={item.last.status} />
                    <span>Last run {ago(item.last.created_at, now)}</span>
                  </Link>
                ) : <span>Never run</span>}
            </span>
            <Button disabled={Boolean(why)} title={why || undefined} label={`Run ${item.name}${why ? `. ${why}` : ""}`} onPress={() => shell.run(item.name)}>Run</Button>
          </li>
        )
      })}
    </ul>
  )
}
