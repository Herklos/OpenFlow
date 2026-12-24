import { View } from "react-native"
import { useTheme } from "../../../openboard/src/theme"
import type { RunState } from "../../../../src/flow/types.ts"
import { pretty, usageText } from "../model/format.ts"
import { TextLink } from "../ui/parts"
import { Code, T } from "../ui/text"
import { Section } from "./node-panel"

/** What the side column shows while no node is picked. */
export function RunSummaryPanel({ run }: { run: RunState }) {
  const { theme } = useTheme()
  return (
    <View style={{ gap: theme.space[5] }}>
      <T step="row" color="ink3">Pick a node in the graph to see what it did.</T>
      {run.parent ? <TextLink href={`/run?id=${encodeURIComponent(run.parent.run)}`}>Started by {run.parent.node} of run {run.parent.run}</TextLink> : null}
      {usageText(run.usage) ? <Section title="Usage"><T step="row">{usageText(run.usage)}</T></Section> : null}
      {Object.keys(run.inputs).length ? <Section title="Inputs"><Code label="Inputs">{pretty(run.inputs)}</Code></Section> : null}
      {run.outputs !== undefined ? <Section title="Outputs"><Code label="Outputs">{pretty(run.outputs)}</Code></Section> : null}
    </View>
  )
}
