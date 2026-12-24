// The log of a step with proposals: of one of them at a time, or of who picked.
import { useState, type ReactNode } from "react"
import type { NodeState } from "../../../../src/flow/types.ts"
import { partName } from "../model/node-text.ts"
import { Select } from "../ui/select"

export function PartLogs({ state, log }: { state: NodeState; log: (index: number) => ReactNode }) {
  const parts = (state.proposals ?? []).map((p) => p.index)
  const [at, setAt] = useState<number>()
  const index = at ?? state.proposals?.find((p) => p.picked)?.index ?? parts[0] ?? 0
  const named = (i: number) => partName(i, state).replace(/^./, (c) => c.toUpperCase())
  return (
    <>
      <Select label="Log to show" value={String(index)} onChange={(value) => setAt(Number(value))} options={[...parts, parts.length].map((i) => ({ value: String(i), label: named(i) }))} />
      {log(index)}
    </>
  )
}
