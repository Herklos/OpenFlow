import type { RunState, Usage } from "../../../../src/flow/types.ts"
import { pretty, usageText } from "../model/format.ts"
import { Code, Text, TextLink } from "../ui/text"

/** What the side column shows while no stop is picked. */
export function RunSummaryPanel({ run, total }: { run: RunState; total: Usage }) {
  return (
    <div className="of-panel-body">
      <Text size={13} tone="ink2">Pick a stop on the graph to see what it did.</Text>
      {run.parent ? <TextLink href={`/run?id=${encodeURIComponent(run.parent.run)}`}>Started by {run.parent.node} of run {run.parent.run}</TextLink> : null}
      {usageText(total) ? <section><h3>Usage</h3><Text size={13}>{usageText(total)}</Text></section> : null}
      {Object.keys(run.inputs).length ? <section><h3>Inputs</h3><Code label="Inputs">{pretty(run.inputs)}</Code></section> : null}
      {run.outputs !== undefined ? <section><h3>Outputs</h3><Code label="Outputs">{pretty(run.outputs)}</Code></section> : null}
    </div>
  )
}
