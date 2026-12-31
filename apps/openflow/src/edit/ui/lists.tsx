// Editors for lists of things: the fields of an output shape, inputs, a person's choices and plain name/value pairs.
import { useState } from "react"
import { parseDocument, stringify } from "yaml"
import { Button, Input, Select, Switch, TextArea } from "../../ui"
import { isRaw, type Plain, type Raw } from "../model/doc.ts"
import { renameKey, type Path } from "../model/fields.ts"
import { specMap } from "../model/graph.ts"
import { fieldsOf, schemaOf, type Field } from "../model/shape.ts"
import { asText, type Bound } from "./controls"
import { ColumnsEditor } from "./steps/columns"

const TYPES = [{ value: "string", label: "Text" }, { value: "number", label: "Number" }, { value: "boolean", label: "Yes or no" }, { value: "array", label: "List" }, { value: "object", label: "Object" }]
const INPUT_TYPES = [...TYPES.slice(0, 3), { value: "json", label: "Any JSON" }]

const freeName = (taken: string[], base: string) => { let name = base; for (let n = 2; taken.includes(name); n++) name = `${base}_${n}`; return name }

export function Problem({ bound, path }: { bound: Bound; path: string }) {
  return <>{bound.problems(path).map((p, i) => <p key={i} className="of-ed-error" role="alert">{p.message}</p>)}</>
}

function Head({ title, name }: { title: string; name: string }) {
  return <div className="of-ed-head"><h3>{title}</h3><code aria-hidden="true">{name}</code></div>
}

/** A name that is committed when the field is left, so half-typed names never rename anything. */
/** `check` says why a name can not be used: it is shown, and the name is not written. */
export function Name({ value, label, onCommit, check }: { value: string; label: string; onCommit: (next: string) => void; check?: (next: string) => string | undefined }) {
  const [text, setText] = useState<string | null>(null)
  const bad = text && text !== value ? check?.(text) : undefined
  const commit = () => { if (bad) return; if (text && text !== value) onCommit(text); setText(null) }
  return (
    <div onBlur={commit}>
      <Input label={label} mono value={text ?? value} onChange={setText} onEnter={commit} />
      {bad ? <p className="of-ed-error" role="alert">{bad}</p> : null}
    </div>
  )
}

function ValueText({ value, label, placeholder, onChange }: { value: Plain | undefined; label: string; placeholder?: string; onChange: (value: Plain | undefined) => void }) {
  // Numbers, true, false and lists are written as such; everything else is text.
  const [typed, setTyped] = useState<string | null>(null)
  const shown = value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value)
  const change = (text: string) => {
    setTyped(text)
    let next: Plain = text
    try { const parsed = JSON.parse(text) as Plain; if (parsed !== null && typeof parsed !== "string") next = parsed } catch { /* text */ }
    onChange(text === "" ? undefined : next)
  }
  return <div onBlur={() => setTyped(null)}><Input label={label} placeholder={placeholder} value={typed ?? shown} onChange={change} /></div>
}

export function ShapeEditor({ bound, path, title, empty = "Free text. Add fields to require a structured answer that later steps can read." }: { bound: Bound; path: Path; title: string; empty?: string }) {
  const value = bound.get(path)
  const fields = fieldsOf(value)
  const [yaml, setYaml] = useState<string | null>(null)
  const [bad, setBad] = useState("")
  const [pending, setPending] = useState<Field[] | null>(null)
  const write = (next: Field[]) => {
    // A field without a name is kept here until it has one.
    setPending(next.some((f) => !f.name) ? next : null)
    bound.set(path, schemaOf(next.filter((f) => f.name)), "Change the output shape")
  }
  const rows = pending ?? fields ?? []
  const change = (i: number, patch: Partial<Field>) => write(rows.map((f, at) => (at === i ? { ...f, ...patch } : f)))
  if (!fields) {
    const commit = () => {
      if (yaml === null) return
      const doc = parseDocument(yaml)
      if (doc.errors.length) return setBad(doc.errors[0]!.message.split("\n")[0]!)
      setBad("")
      bound.set(path, (doc.toJS() ?? undefined) as Plain | undefined, "Change the output shape")
      setYaml(null)
      bound.editor.seal()
    }
    return (
      <section className="of-ed-section">
        <Head title={title} name={path.join(".")} />
        <p className="of-ed-hint">This shape says more than a list of fields can show, so it is edited as YAML.</p>
        <div onBlur={commit}><TextArea label={`${title} as YAML`} mono rows={8} value={yaml ?? stringify(value)} onChange={setYaml} /></div>
        {bad ? <p className="of-ed-error" role="alert">{bad}</p> : null}
        <Problem bound={bound} path={path.join(".")} />
      </section>
    )
  }
  return (
    <section className="of-ed-section" onBlur={bound.editor.seal}>
      <Head title={title} name={path.join(".")} />
      {rows.length ? null : <p className="of-ed-hint">{empty}</p>}
      {rows.map((field, i) => (
        <div className="of-ed-item" key={i}>
          <div className="of-ed-cols">
            <Input label="Field name" placeholder="name" mono value={field.name} onChange={(name) => { if (!name || !rows.some((f, at) => at !== i && f.name === name)) change(i, { name }) }} />
            <Select label="Field type" value={field.type} options={TYPES} onChange={(type) => change(i, { type: type as Field["type"] })} />
          </div>
          {field.type === "string" ? <Input label="Allowed values, separated by commas" placeholder="Allowed values, such as accept, reject" value={field.values} onChange={(values) => change(i, { values })} /> : null}
          <div className="of-ed-between">
            <Switch label="Required" checked={field.required} onChange={(required) => change(i, { required })} />
            <Button kind="quiet" small label={`Remove field ${field.name}`} onPress={() => write(rows.filter((_, at) => at !== i))}>Remove</Button>
          </div>
        </div>
      ))}
      <Problem bound={bound} path={path.join(".")} />
      <Button small onPress={() => write([...rows, { name: freeName(rows.map((f) => f.name), "field"), type: "string", required: true, values: "" }])}>Add a field</Button>
    </section>
  )
}

/** `inputs` of a flow and `fields` of a person's question. */
export function SpecEditor({ bound, name, title, empty, add }: { bound: Bound; name: "inputs" | "fields"; title: string; empty: string; add: string }) {
  const value = bound.get([name])
  const specs = isRaw(value) ? Object.entries(value) : []
  const read = specMap(value)
  return (
    <section className="of-ed-section" onBlur={bound.editor.seal}>
      <Head title={title} name={name} />
      {specs.length ? null : <p className="of-ed-hint">{empty}</p>}
      {specs.map(([key, raw], i) => {
        const spec = (read[key] ?? {}) as Record<string, Plain | undefined>
        const type = asText(spec.type) || "string"
        return (
          <div className="of-ed-item" key={i}>
            <div className="of-ed-cols">
              <Name label="Name" value={key} onCommit={(next) => bound.editor.apply((text) => renameKey(text, bound.target, [name], key, next), `Rename ${key}`)} />
              <Select label="Type" value={type} options={name === "fields" ? [...INPUT_TYPES, { value: "table", label: "Table to correct" }] : INPUT_TYPES} onChange={(v) => (v === "table" && spec.columns === undefined ? bound.set([name, key], { ...(spec as Raw), type: v, columns: { column_1: "string" } }, "Ask for a table") : bound.set([name, key, "type"], v))} />
            </div>
            <Input label="Description" placeholder="Description" value={asText(spec.description)} onChange={(v) => bound.set([name, key, "description"], v)} />
            <ValueText label="Default value" placeholder={type === "table" ? "Its rows, such as {{ nodes.read.output.lines }}" : "Default value"} value={spec.default} onChange={(v) => bound.set([name, key, "default"], v)} />
            {type === "table" ? <ColumnsEditor bound={bound} path={[name, key, "columns"]} label={`Columns of ${key}`} /> : null}
            <div className="of-ed-between">
              <Switch label="Required" checked={spec.required === true} onChange={(on) => bound.set([name, key, "required"], on || undefined)} />
              <Button kind="quiet" small label={`Remove ${key}`} onPress={() => bound.set([name, key], undefined, `Remove ${key}`)}>Remove</Button>
            </div>
            <Switch label="About a person: left out of notifications and knowledge" checked={isRaw(raw) && raw.personal === true} onChange={(on) => bound.set([name, key, "personal"], on || undefined)} />
            {name === "fields" && type === "string" ? <Switch label="Names one of the people" checked={spec.person === true} onChange={(on) => bound.set([name, key, "person"], on || undefined)} /> : null}
            <Problem bound={bound} path={`${name}.${key}`} />
          </div>
        )
      })}
      <Button small onPress={() => bound.set([name, freeName(specs.map(([k]) => k), name === "inputs" ? "input" : "field")], { type: "string" }, add)}>{add}</Button>
    </section>
  )
}

/** `hide`: names that have a field of their own elsewhere in the form. */
export function PairsEditor({ bound, path, title, add, empty, base = "name", initial = "value", hide = [] }: { bound: Bound; path: Path; title: string; add: string; empty: string; base?: string; initial?: string; hide?: string[] }) {
  const value = bound.get(path)
  const pairs = isRaw(value) ? Object.entries(value).filter(([name]) => !hide.includes(name)) : []
  return (
    <section className="of-ed-section" onBlur={bound.editor.seal}>
      <Head title={title} name={path.join(".")} />
      {pairs.length ? null : <p className="of-ed-hint">{empty}</p>}
      {pairs.map(([key, item], i) => (
        <div className="of-ed-pair" key={i}>
          <Name label="Name" value={key} onCommit={(next) => bound.editor.apply((text) => renameKey(text, bound.target, path, key, next), `Rename ${key}`)} />
          <ValueText label={`Value of ${key}`} value={item} onChange={(v) => bound.set([...path, key], v ?? null)} />
          <Button kind="quiet" small label={`Remove ${key}`} onPress={() => bound.set([...path, key], undefined, `Remove ${key}`)}>Remove</Button>
        </div>
      ))}
      <Problem bound={bound} path={path.join(".")} />
      <Button small onPress={() => bound.set([...path, freeName([...pairs.map(([k]) => k), ...hide], base)], initial, add)}>{add}</Button>
    </section>
  )
}

const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")

/** `approvals` is a number, or `{of, alone}`: a new number keeps the rest of the map. */
function HowMany({ option, onChange }: { option: Raw; onChange: (next: Plain | undefined) => void }) {
  const map = isRaw(option.approvals) ? option.approvals : undefined
  const count = asText(map ? map.of : option.approvals) || "1"
  const label = (n: string) => (n === "1" ? "One person is enough" : `Takes ${n} different people${map?.alone === true ? ", or the owner while no people are named" : ""}`)
  return <Select label={`How many people choose ${asText(option.label)}`} value={count} options={[...new Set(["1", "2", "3", count])].map((n) => ({ value: n, label: label(n) }))} onChange={(n) => onChange(n === "1" ? undefined : map ? { ...map, of: Number(n) } : Number(n))} />
}

/** `usual`: the choices there are when none are written. */
export function ChoicesEditor({ bound, usual = [{ id: "approve", label: "Approve" }, { id: "reject", label: "Reject" }], title = "Choices", many }: { bound: Bound; usual?: { id: string; label: string }[]; title?: string; /** A choice may take several people. */ many?: boolean }) {
  const ids: Plain[] = usual.map((o) => o.id)
  const value = bound.get(["options"])
  const written = Array.isArray(value) ? value : []
  const rows = (written.length ? written : ids).map((o) => (isRaw(o) ? o : { id: asText(o), label: asText(o) }))
  // Editing a default choice writes the list out in full first.
  const set = (i: number, key: "id" | "label" | "recommended" | "approvals", next: Plain | undefined) => {
    const option = written[i]
    if (written.length && isRaw(option)) return bound.set(["options", i, key], next, "Change a choice")
    const all: Plain[] = rows.map((o) => (Object.keys(o).length === 2 && o.id === o.label ? asText(o.id) : o))
    all[i] = { ...rows[i], [key]: next ?? "" }
    bound.set(["options"], all, "Change a choice")
  }
  const remove = (i: number) => bound.set(["options"], (written.length ? written : ids).filter((_, at) => at !== i), "Remove a choice")
  return (
    <section className="of-ed-section" onBlur={bound.editor.seal}>
      <Head title={title} name="options" />
      {written.length ? null : <p className="of-ed-hint">{usual.map((o) => o.label).join(" and ")}, unless you change it.</p>}
      {rows.map((option, i) => (
        <div className="of-ed-item" key={i}>
          <div className="of-ed-cols">
            <Input label="Button text" value={asText(option.label)} onChange={(label) => set(i, "label", label)} />
            <Input label="Value used in conditions" mono value={asText(option.id)} onChange={(id) => set(i, "id", id.includes(" ") ? slug(id) : id)} />
          </div>
          <div className="of-ed-between">
            <Switch label="Recommended" checked={option.recommended === true} onChange={(on) => set(i, "recommended", on || undefined)} />
            <Button kind="quiet" small disabled={rows.length < 2} label={`Remove choice ${asText(option.label)}`} onPress={() => remove(i)}>Remove</Button>
          </div>
          {many ? <HowMany option={option} onChange={(next) => set(i, "approvals", next)} /> : null}
        </div>
      ))}
      <Problem bound={bound} path="options" />
      <Button small onPress={() => bound.set(["options"], [...(written.length ? written : ids), freeName(rows.map((o) => asText(o.id)), "choice")], "Add a choice")}>Add a choice</Button>
    </section>
  )
}
