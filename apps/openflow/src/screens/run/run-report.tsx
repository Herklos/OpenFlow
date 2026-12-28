// A run on paper: what it was given, what each step did and who decided, and what came out. Drawn while printing.
import type { FlowNode, Json, NodeState, OutputSchema, RunState } from "../../../../../src/flow/types.ts"
import { dateText } from "../../data/format.ts"
import { Value } from "../../data/value"
import { duration } from "../../model/format.ts"
import { errorText, nodeTitle } from "../../model/node-text.ts"
import { statusLook } from "../../model/status.ts"
import { usePrinting } from "../../api/use-printing.ts"
import { SAME_MAKER, sameMaker } from "../model/review.ts"
import { outputView } from "../node-output"

const when = (at: string | undefined) => (at ? dateText(at, "datetime") ?? at : "")

function Step({ node, state }: { node: FlowNode; state: NodeState }) {
  const took = state.started_at && state.ended_at ? duration(Date.parse(state.ended_at) - Date.parse(state.started_at)) : ""
  const facts = [statusLook(state.status).label, when(state.started_at), took && `took ${took}`, state.visit > 1 && `done ${state.visit} times, the last is shown`, state.items && `${state.items.done} of ${state.items.total} items`]
  return (
    <section>
      <h2>{nodeTitle(node)}</h2>
      <p className="facts">{facts.filter(Boolean).join(", ")}</p>
      {sameMaker(state) ? <p>{SAME_MAKER}</p> : null}
      {state.error ? <p>{errorText(state.error)}</p> : null}
      {state.output === undefined || state.output === null ? null : outputView(node, state.output, state.attempts[state.attempts.length - 1]?.exit_code, `Output of ${node.id}`, Boolean(node.for_each))}
    </section>
  )
}

export function RunReport({ run }: { run: RunState }) {
  if (!usePrinting()) return null
  const done = run.def.nodes.filter((node) => run.nodes[node.id]?.visit)
  const left = run.def.nodes.length - done.length
  return (
    <article className="of-report">
      <header>
        <h1>{run.title ?? run.def.title ?? run.flow}</h1>
        <p className="facts">{[run.def.title ?? run.flow, statusLook(run.status).label, `started ${when(run.first_started_at ?? run.started_at ?? run.created_at)}`, run.ended_at && `ended ${when(run.ended_at)}`].filter(Boolean).join(", ")}</p>
        <p className="facts">Run {run.id}, printed {when(new Date().toISOString())}</p>
        {run.error ? <p>{run.error.node ? `${run.error.node}: ` : ""}{errorText(run.error)}</p> : null}
      </header>
      {Object.keys(run.inputs).length ? <section><h2>Given</h2><Value value={run.inputs} schema={{ type: "object", properties: run.def.inputs } as unknown as OutputSchema} label="Inputs" /></section> : null}
      {done.map((node) => <Step key={node.id} node={node} state={run.nodes[node.id]!} />)}
      {left ? <p className="facts">{left === 1 ? "1 step was" : `${left} steps were`} not reached.</p> : null}
      {run.outputs !== undefined && run.outputs !== null ? <section><h2>Result</h2><Value value={run.outputs as Json} label="Outputs" /></section> : null}
    </article>
  )
}
