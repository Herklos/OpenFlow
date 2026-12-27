import { useState } from "react"
import type { FlowEvent, Json, OutputSchema, RunState, Usage } from "../../../../../src/flow/types.ts"
import { pretty } from "../../model/format.ts"
import { Value } from "../../data/value"
import { Button } from "../../ui/button"
import { Code, Text, TextLink } from "../../ui/text"
import { filesOf } from "../model/files.ts"
import { RunFiles } from "../run-files"
import { CostTable } from "./cost-table"

/** Named values the way every step shows its own, with the raw text a press away. */
function Values({ title, value, schema }: { title: string; value: Json; schema?: OutputSchema }) {
  const [raw, setRaw] = useState(false)
  return (
    <section>
      <h3>{title}</h3>
      {raw ? <Code label={title}>{pretty(value)}</Code> : <Value value={value} schema={schema} label={title} />}
      <Button kind="quiet" small pressed={raw} label={`Show raw ${title.toLowerCase()}`} onPress={() => setRaw(!raw)}>Show raw</Button>
    </section>
  )
}

/** What the side column shows while no stop is picked. */
export function RunSummaryPanel({ run, total, events, at }: { run: RunState; total: Usage; events: FlowEvent[]; at: number | null }) {
  const files = filesOf(run)
  return (
    <div className="of-panel-body">
      <Text size={13} tone="ink2">Pick a stop on the graph to see what it did.</Text>
      {run.parent ? <TextLink href={`/run?id=${encodeURIComponent(run.parent.run)}`}>Started by {run.parent.node} of run {run.parent.run}</TextLink> : null}
      {Object.keys(run.inputs).length ? <Values title="Inputs" value={run.inputs} schema={{ type: "object", properties: run.def.inputs } as unknown as OutputSchema} /> : null}
      <CostTable run={run} events={events} total={total} at={at} />
      {files.length ? <RunFiles run={run} files={files} steps /> : null}
      {run.outputs !== undefined ? <Values title="Outputs" value={run.outputs as Json} /> : null}
    </div>
  )
}
