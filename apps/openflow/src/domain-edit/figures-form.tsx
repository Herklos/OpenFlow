// A figures screen: the kind it counts, its figures, and what the bars are grouped by and show.
import type { KindDef } from "../../../../src/flow/types.ts"
import { fieldTitle, isLink } from "../records/model/records.ts"
import { Button } from "../ui"
import { Choose, Errors, Item, Order, problemsAt, textAt, TextField, write, type Where } from "../edit/file/fields"
import { dateFields, KindField, useKind, WhereField } from "./records-form"
import { append, itemsOf, move, remove, valueAt, type Path } from "./model.ts"

const AS = [{ value: "", label: "Number of records" }, { value: "sum", label: "Sum" }, { value: "average", label: "Average" }, { value: "min", label: "Smallest" }, { value: "max", label: "Largest" }]
const EVERY = [{ value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "quarter", label: "Quarter" }, { value: "year", label: "Year" }]
const MAX = 6

/** What is counted and of which field, written together so that the file never holds half of it. */
function MeasureFields({ editor, path, kind, dates }: Where & { kind: KindDef; dates: boolean }) {
  const of = textAt(editor, [...path, "of"])
  const as = textAt(editor, [...path, "as"]) || (of ? "sum" : "")
  const shown = as === "count" ? "" : as
  const numbers = Object.entries(kind.fields).filter(([, spec]) => spec.type === "number").map(([name]) => name)
  const names = dates && (shown === "min" || shown === "max") ? [...numbers, ...dateFields(kind)] : numbers
  const rest = { ...(valueAt(editor.data, path) as Record<string, string> | undefined) }
  delete rest.of
  delete rest.as
  const set = (nextAs: string, nextOf: string) => {
    const next = { ...rest, ...(nextAs ? { as: nextAs, of: nextOf } : {}) }
    write(editor, path, Object.keys(next).length ? next : undefined)
    editor.seal()
  }
  return (
    <>
      <Choose label="Shows" value={shown} options={AS} problems={problemsAt(editor, [...path, "as"])} onChange={(next) => set(next, of || numbers[0] || "")} />
      {shown ? <Choose label="Of the field" value={of} options={names.map((name) => ({ value: name, label: fieldTitle(kind, name) }))} problems={problemsAt(editor, [...path, "of"])} onChange={(next) => set(shown, next)} /> : null}
    </>
  )
}

function ByFields({ editor, path, kind }: Where & { kind: KindDef }) {
  const at = [...path, "by"]
  const raw = valueAt(editor.data, at)
  const field = typeof raw === "string" ? raw : textAt(editor, [...at, "field"])
  const dates = [...dateFields(kind), "created_at", "updated_at"]
  const groups = Object.entries(kind.fields).filter(([, spec]) => (isLink(spec) ? !spec.many : spec.type !== "json" && spec.format !== "markdown" && spec.format !== "multiline")).map(([name]) => name)
  const names = [...groups, ...dates.filter((name) => !groups.includes(name))]
  const label = (name: string) => (name === "created_at" ? "Day created" : name === "updated_at" ? "Day changed" : fieldTitle(kind, name))
  const options = [{ value: "", label: "Nothing: figures only" }, { value: "status", label: "Status" }, { value: "title", label: "Each record" }, ...names.map((name) => ({ value: name, label: label(name) }))]
  const set = (next: string, every?: string) => {
    write(editor, at, !next ? undefined : dates.includes(next) ? { field: next, every: every ?? "month" } : next)
    if (!next) write(editor, [...path, "measure"], undefined)
    editor.seal()
  }
  return (
    <>
      <Choose label="A bar for each" value={field} options={options} problems={problemsAt(editor, at)} onChange={(next) => set(next)} />
      {dates.includes(field) ? <Choose label="Period" value={textAt(editor, [...at, "every"]) || "month"} options={EVERY} problems={[]} onChange={(next) => set(field, next)} /> : null}
    </>
  )
}

export function FiguresForm({ editor, path }: { editor: Where["editor"]; path: Path }) {
  const { kinds, kind } = useKind({ editor, path })
  const list = [...path, "figures"]
  const figures = itemsOf(valueAt(editor.data, list))
  const by = valueAt(editor.data, [...path, "by"])
  const apply = (change: (text: string) => string, label: string) => editor.apply(change, label)
  return (
    <>
      <KindField editor={editor} path={path} kinds={kinds} />
      <WhereField editor={editor} path={path} kind={kind} label="Only those where" placeholder="record.status != 'lost'" />
      <h3>Figures</h3>
      <Errors problems={problemsAt(editor, list)} />
      {!figures.length ? <p className="of-ed-hint">None yet, so the screen shows the number of records.</p> : null}
      {figures.map((figure, i) => {
        const title = String(figure.title || `Figure ${i + 1}`)
        return (
          <Item key={i} title={title} order={<Order name={title} index={i} count={figures.length} onMove={(to) => apply((text) => move(text, list, i, to), "Move a figure")} onRemove={() => apply((text) => remove(text, list, i), "Remove a figure")} />}>
            <TextField editor={editor} path={[...list, i, "title"]} label="Title" />
            {kind ? <MeasureFields editor={editor} path={[...list, i]} kind={kind} dates /> : null}
            <WhereField editor={editor} path={[...list, i]} kind={kind} label="Counts only those where" placeholder="record.status == 'open'" />
          </Item>
        )
      })}
      {figures.length < MAX ? <Button small onPress={() => apply((text) => append(text, list, { title: "Records" }), "Add a figure")}>Add a figure</Button> : null}
      {kind ? <ByFields editor={editor} path={path} kind={kind} /> : null}
      {kind && by !== undefined ? <MeasureFields editor={editor} path={[...path, "measure"]} kind={kind} dates={false} /> : null}
    </>
  )
}
