// One rule: which question it answers, when, and what it answers.
import { useState } from "react"
import type { FlowsPayload, Rule, SaveRulesBody } from "../../../../../src/flow/web/contract.ts"
import type { FlowDef } from "../../../../../src/flow/types.ts"
import { useFlow } from "../../api/live.tsx"
import { useFlowDefs } from "../../api/use-graphs.ts"
import { useResource } from "../../api/use-resource.ts"
import { ConditionBuilder } from "../../forms/condition-builder"
import { valuesAt } from "../../forms/conditions.ts"
import { nodeTitle } from "../../model/node-text.ts"
import { flowsKey } from "../../model/stream.ts"
import { Loading } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Field, Input } from "../../ui/field"
import { Select } from "../../ui/select"
import { Text } from "../../ui/text"
import { asksOf, draftOf, ruleOf, type RuleDraft, type RuleErrors } from "./rules.ts"

type Props = { rule?: Rule; busy: boolean; blocked: string; refused: string; onSave: (rule: SaveRulesBody["rules"][number]) => void; onClose: () => void }

function Form({ rule, def, flows, busy, blocked, refused, onSave, onClose, draft, setDraft }: Props & { def?: FlowDef; flows: { name: string; title?: string }[]; draft: RuleDraft; setDraft: (draft: RuleDraft) => void }) {
  const [errors, setErrors] = useState<RuleErrors>({})
  const asks = asksOf(def)
  const node = asks.find((n) => n.id === draft.node)
  const values = def && node ? valuesAt(def, node.id) : []
  const set = (change: Partial<RuleDraft>) => { setDraft({ ...draft, ...change }); setErrors({}) }
  const pickNode = (id: string) => set({ node: id, choose: asks.find((n) => n.id === id)?.options[0]?.id ?? "", when: { conditions: [] } })
  const save = () => {
    const made = ruleOf(draft, values, rule)
    setErrors(made.errors)
    if (made.rule) onSave(made.rule)
  }
  const every = "conditions" in draft.when ? !draft.when.conditions.length : !draft.when.expression.trim()
  return (
    <div className="of-source-form">
      <Field label="Flow" error={errors.flow}><Select value={draft.flow} onChange={(flow) => set({ flow, node: "", choose: "", when: { conditions: [] } })} options={[{ value: "", label: "Choose a flow" }, ...flows.map((f) => ({ value: f.name, label: f.title ?? f.name }))]} /></Field>
      {draft.flow && !def ? <Loading lines={2} /> : null}
      {def ? asks.length ? <Field label="Question" error={errors.node}><Select value={draft.node} onChange={pickNode} options={[...(node ? [] : [{ value: "", label: "Choose a question" }]), ...asks.map((n) => ({ value: n.id, label: nodeTitle(n) }))]} /></Field> : <p className="of-settings-note">This flow asks nobody anything.</p> : null}
      {node ? (
        <>
          <ConditionBuilder when={draft.when} values={values} wrong={errors.when} onChange={(when) => set({ when })} always="Every time this question is asked." />
          <Field label="Answer" error={errors.choose}><Select value={draft.choose} onChange={(choose) => set({ choose })} options={node.options.map((o) => ({ value: o.id, label: o.label }))} /></Field>
          <Field label="At most, in a day (optional)" hint="After that the question waits for a person." error={errors.max}><Input value={draft.max} inputMode="numeric" onChange={(max) => set({ max })} /></Field>
          {every ? <p>Without a condition nobody sees this question any more{draft.max ? `, up to ${draft.max} times a day` : ""}.</p> : null}
        </>
      ) : null}
      {refused ? <Text size={13} tone="failed" alert>{refused}</Text> : null}
      <div className="of-actions">
        <Button kind="primary" busy={busy} disabled={Boolean(blocked)} title={blocked || undefined} onPress={save}>{rule ? "Save the rule" : "Add the rule"}</Button>
        <Button onPress={onClose}>Cancel</Button>
      </div>
    </div>
  )
}

export function RuleForm(props: Props) {
  const flow = useFlow()
  const all = useResource<FlowsPayload>(flow.client, "/flows", flowsKey(flow.live)).data?.flows
  const [draft, setDraft] = useState<RuleDraft | undefined>(props.rule ? undefined : draftOf(undefined, []))
  const name = draft?.flow ?? props.rule?.flow ?? ""
  const def = useFlowDefs(name ? [name] : [])[name]
  // A rule that is there is read against its flow: which of its conditions the choices can say.
  const shown = draft ?? (def && props.rule ? draftOf(props.rule, valuesAt(def, props.rule.node)) : undefined)
  if (!all || !shown) return <Loading lines={3} />
  return <Form {...props} def={def} flows={all.filter((f) => f.valid)} draft={shown} setDraft={setDraft} />
}
