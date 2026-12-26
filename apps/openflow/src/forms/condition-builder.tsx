// "When …" as a sentence of choices, or as an expression for what choices can not say.
import { useState } from "react"
import { choiceText } from "../data/format.ts"
import { Button } from "../ui/button"
import { Field, Input } from "../ui/field"
import { Select } from "../ui/select"
import { TypedInput } from "./controls"
import { newCondition, signName, signsFor, type Condition, type Sign, type Value } from "./conditions.ts"

export type When = { conditions: Condition[] } | { expression: string }

function Line({ condition, values, at, wrong, onChange, onRemove }: { condition: Condition; values: Value[]; at: number; wrong?: string; onChange: (next: Condition) => void; onRemove: () => void }) {
  const value = values.find((v) => v.path === condition.path)
  const name = `Condition ${at + 1}`
  const other = !value ? null : value.type === "boolean"
    ? <Select label={`${name}, value`} value={condition.value} onChange={(next) => onChange({ ...condition, value: next })} options={[{ value: "true", label: "Yes" }, { value: "false", label: "No" }]} />
    : value.choices ? <Select label={`${name}, value`} value={condition.value} onChange={(next) => onChange({ ...condition, value: next })} options={value.choices.map((c) => ({ value: String(c), label: choiceText(String(c)) }))} />
    : <TypedInput label={`${name}, value`} type={value.type === "date" ? "date" : "text"} inputMode={value.type === "number" ? "decimal" : undefined} unit={value.unit} value={condition.value} onChange={(next) => onChange({ ...condition, value: next })} />
  const twice = new Set(values.map((v) => v.label).filter((label, i, all) => all.indexOf(label) !== i))
  return (
    <li>
      <span className="of-word" aria-hidden="true">{at ? "and" : "when"}</span>
      <div className="parts">
        <Select label={name} value={condition.path} onChange={(path) => onChange(newCondition(values.find((v) => v.path === path)!))} options={values.map((v) => ({ value: v.path, label: twice.has(v.label) ? `${v.label} (${v.group})` : v.label }))} />
        {value ? <Select label={`${name}, comparison`} value={condition.sign} onChange={(sign) => onChange({ ...condition, sign: sign as Sign })} options={signsFor(value).map((sign) => ({ value: sign, label: signName(value, sign) }))} /> : null}
        {other}
      </div>
      <Button kind="quiet" small label={`Remove condition ${at + 1}`} onPress={onRemove}>Remove</Button>
      {wrong ? <p className="error" role="alert">{wrong}</p> : null}
    </li>
  )
}

export function ConditionBuilder({ when, values, wrong, onChange, always }: { when: When; values: Value[]; wrong?: { at: number; problem: string }; onChange: (next: When) => void; /** What no condition means. */ always: string }) {
  const [typing, setTyping] = useState("expression" in when)
  if ("expression" in when) {
    return (
      <div className="of-stack" style={{ gap: 8 }}>
        <Field label="When" hint="An expression over inputs and nodes, such as nodes.read.output.amount < 50. Leave it empty for every time." error={wrong?.problem}><Input mono value={when.expression} autoFocus={!typing} onChange={(expression) => onChange({ expression })} /></Field>
        {values.length && !when.expression.trim() ? <div><Button small kind="quiet" onPress={() => { setTyping(false); onChange({ conditions: [] }) }}>Choose from a list instead</Button></div> : null}
      </div>
    )
  }
  const { conditions } = when
  const put = (next: Condition[]) => onChange({ conditions: next })
  return (
    <div className="of-conditions">
      {conditions.length ? (
        <ol>{conditions.map((c, i) => <Line key={i} condition={c} values={values} at={i} wrong={wrong?.at === i ? wrong.problem : undefined} onChange={(next) => put(conditions.map((old, at) => (at === i ? next : old)))} onRemove={() => put(conditions.filter((_, at) => at !== i))} />)}</ol>
      ) : <p>{always}</p>}
      <div className="of-actions">
        {values.length ? <Button small onPress={() => put([...conditions, newCondition(values[0]!)])}>Add a condition</Button> : null}
        {conditions.length ? null : <Button small kind="quiet" onPress={() => onChange({ expression: "" })}>Write an expression</Button>}
      </div>
    </div>
  )
}
