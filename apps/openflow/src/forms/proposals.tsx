// The proposals of an agent step side by side. While one is to be picked, no model is named.
import { useState } from "react"
import type { AgentNode, NodeState, RunState } from "../../../../src/flow/types.ts"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { modelUnknown } from "../../../../src/flow/run/proposals/words.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useRunStates } from "../api/use-graphs.ts"
import { Compare, type Side } from "../blocks/compare"
import { Fold } from "../data/fold"
import { Loading } from "../ui/banner"
import { Button } from "../ui/button"
import { Field, TextArea } from "../ui/field"
import { Markdown } from "../ui/markdown.ts"
import { Text } from "../ui/text"

/** `need` makes them a question; without it they are only shown. */
export function Proposals({ node, state, need, onDone }: { node: AgentNode; state: NodeState; need?: NeedItem; onDone?: () => void }) {
  const { blocked } = useFlow()
  const { send, busy, error } = useGesture()
  const [why, setWhy] = useState("")
  const [picked, setPicked] = useState("")
  const [sent, setSent] = useState(false)
  const sides = (state.proposals ?? []).map((p): Side => ({
    id: p.id, name: `Proposal ${p.id}`, value: p.output, marked: p.picked,
    about: [p.picked ? "Picked" : "", modelUnknown(state) ? "" : p.model].filter(Boolean).join(". ") || undefined,
    error: p.error ? p.error.message : p.output === undefined ? "It is not ready." : undefined,
  }))
  const chosen = state.proposals?.find((p) => p.picked)
  const pick = async (id: string) => {
    if (!need) return
    setPicked(id)
    if (!await send({ type: "decide", run: need.run, node: need.node, index: need.index, since: need.request.since, choice: id, note: why.trim() || undefined }, `Picked proposal ${id}.`)) return
    setSent(true)
    onDone?.()
  }
  return (
    <div className="of-stack" style={{ gap: 12 }}>
      {need ? <p>Pick the one that goes on. The models are named after you pick.</p> : null}
      {need && node.isolation === "worktree" ? <Fold height={240}><div className="of-prompt-text"><Markdown text={need.request.prompt} /></div></Fold> : null}
      <Compare
        label={`Proposals of ${node.title ?? node.id}`}
        sides={sides}
        schema={node.output}
        foot={need && !sent ? (side) => (need.request.options.some((o) => o.id === side.id) ? <Button small busy={Boolean(busy) && picked === side.id} disabled={Boolean(blocked) || Boolean(busy)} onPress={() => { void pick(side.id) }}>Pick {side.id}</Button> : null) : undefined}
      />
      {chosen?.why ? <p>Why {chosen.id}: {chosen.why}</p> : null}
      {need && !sent ? <Field label="Why (optional)"><TextArea rows={2} value={why} onChange={setWhy} /></Field> : null}
      {sent && !chosen ? <Text size={13} tone="ink2" alert>You picked {picked}. Waiting for the run to go on.</Text> : null}
      {blocked && need ? <Text size={12} tone="ink2">{blocked}</Text> : null}
      {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
    </div>
  )
}

export function ProposalsRequest({ need, onDone }: { need: NeedItem; onDone?: () => void }) {
  const run: RunState | undefined = useRunStates([need.run])[need.run]
  const node = run?.def.nodes.find((n) => n.id === need.node)
  const state = run?.nodes[need.node]
  if (node?.type !== "agent" || !state) return <Loading />
  return <Proposals node={node} state={state} need={need} onDone={onDone} />
}
