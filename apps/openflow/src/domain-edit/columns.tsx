// The lists inside a screen: board columns, value columns (table and card) and dashboard blocks.
import { plainName } from "../data/format.ts"
import type { Ref } from "../edit/model/available.ts"
import { CheckList } from "../edit/ui/controls"
import { Button } from "../ui/button"
import { Select } from "../ui/select"
import { Errors, ExprField, Item, Order, problemsAt, Rest, SelectField, textAt, TextField, write } from "../edit/file/fields"
import { append, blockChoices, FORMATS, freeName, idOf, itemsOf, listOf, move, remove, screenName, screensOf, STATUSES, valueAt, WIDTHS, type Path, type Plain } from "./model.ts"
import type { FileEditor } from "../edit/file/use-file-editor.ts"

/** Whether something is wrong inside the item, which keeps it open. */
const under = (editor: FileEditor, path: Path) => editor.problems.some((p) => p.path.startsWith(`${path.join(".")}.`))

type Props = { editor: FileEditor; path: Path }

function useList(editor: FileEditor, path: Path, noun: string) {
  const items = itemsOf(valueAt(editor.data, path))
  const act = (operation: (text: string) => string, label: string) => { editor.apply(operation, label); editor.seal() }
  return {
    items,
    add: (value: Plain) => act((text) => append(text, path, value), `Add a ${noun}`),
    order: (index: number, name: string) => (
      <Order name={name} index={index} count={items.length} onMove={(to) => act((text) => move(text, path, index, to), `Move a ${noun}`)} onRemove={() => act((text) => remove(text, path, index), `Remove a ${noun}`)} />
    ),
  }
}

export function BoardColumns({ editor, path, steps, refs }: Props & { steps: string[]; refs: Ref[] }) {
  const list = useList(editor, path, "column")
  return (
    <section className="of-ed-section">
      <h3>Columns</h3>
      {list.items.length ? null : <p className="of-ed-hint">Without columns the board has Queued, Running, Needs you, Done and Failed.</p>}
      <Errors problems={editor.problems.filter((p) => p.path === path.join("."))} />
      {list.items.map((column, i) => {
        const at = [...path, i]
        const name = textAt(editor, [...at, "title"]) || plainName(textAt(editor, [...at, "id"])) || `Column ${i + 1}`
        return (
          <Item key={i} title={name} order={list.order(i, name)} brief={[...listOf(column.status), ...listOf(column.nodes), textAt(editor, [...at, "when"])].filter(Boolean).join(", ")} problems={under(editor, at)}>
            <Rest editor={editor} path={at} known={["id", "title", "status", "nodes", "when"]} />
            <TextField editor={editor} path={[...at, "title"]} label="Title" placeholder={textAt(editor, [...at, "id"])} />
            <TextField editor={editor} path={[...at, "id"]} label="Name" mono />
            <CheckList label="Run status" name="status" options={STATUSES} chosen={listOf(column.status)} empty="" problems={problemsAt(editor, [...at, "status"])} onChange={(next) => write(editor, [...at, "status"], next)} />
            <CheckList label="At one of these steps" name="nodes" options={steps} chosen={listOf(column.nodes)} empty="The flows have no steps yet." problems={problemsAt(editor, [...at, "nodes"])} onChange={(next) => write(editor, [...at, "nodes"], next)} />
            <ExprField editor={editor} path={[...at, "when"]} label="Only when" placeholder="inputs.priority == 'high'" refs={refs} />
          </Item>
        )
      })}
      <Button small onPress={() => list.add({ id: freeName(list.items.map((c) => String(c.id)), "column") })}>Add a column</Button>
    </section>
  )
}

const FORMAT_OPTIONS = [{ value: "", label: "Decided by the value" }, ...FORMATS.map((f) => ({ value: f, label: f }))]

export function ValueColumns({ editor, path, refs, title, noun, empty }: Props & { refs: Ref[]; title: string; noun: string; empty: string }) {
  const list = useList(editor, path, noun)
  return (
    <section className="of-ed-section">
      <h3>{title}</h3>
      {list.items.length ? null : <p className="of-ed-hint">{empty}</p>}
      <Errors problems={editor.problems.filter((p) => p.path === path.join("."))} />
      {list.items.map((_, i) => {
        const at = [...path, i]
        const name = textAt(editor, [...at, "title"]) || `${noun} ${i + 1}`
        return (
          <Item key={i} title={name} order={list.order(i, name)} brief={textAt(editor, [...at, "value"])} problems={under(editor, at)}>
            <Rest editor={editor} path={at} known={["title", "value", "format", "unit"]} />
            <TextField editor={editor} path={[...at, "title"]} label="Title" />
            <ExprField editor={editor} path={[...at, "value"]} label="Value" placeholder="inputs.topic" refs={refs} />
            <div className="of-ed-cols">
              <SelectField editor={editor} path={[...at, "format"]} label="Shown as" options={FORMAT_OPTIONS} />
              <TextField editor={editor} path={[...at, "unit"]} label="Unit" placeholder="EUR, kg" />
            </div>
          </Item>
        )
      })}
      <Button small onPress={() => list.add({ title: `${noun} ${list.items.length + 1}`.replace(/^./, (c) => c.toUpperCase()), value: "run.id" })}>Add a {noun}</Button>
    </section>
  )
}

export function Blocks({ editor, path, own }: Props & { own: string }) {
  const list = useList(editor, path, "block")
  const choices = blockChoices(screensOf(editor.data), own)
  const options = choices.map((s) => ({ value: idOf(s), label: typeof s.title === "string" ? s.title : screenName(s.type) }))
  return (
    <section className="of-ed-section">
      <h3>Blocks</h3>
      <Errors problems={editor.problems.filter((p) => p.path === path.join("."))} />
      {choices.length ? null : <p className="of-ed-hint">Add another screen first. A dashboard shows screens of this domain, except forms and dashboards.</p>}
      {list.items.map((block, i) => {
        const at = [...path, i]
        const name = options.find((o) => o.value === block.screen)?.label ?? `Block ${i + 1}`
        return (
          <Item key={i} title={name} order={list.order(i, name)}>
            <Rest editor={editor} path={at} known={["screen", "width"]} />
            <SelectField editor={editor} path={[...at, "screen"]} label="Screen" options={options} />
            <SelectField editor={editor} path={[...at, "width"]} label="Width" options={WIDTHS} />
          </Item>
        )
      })}
      {options.length ? (
        <Select label="Add a block" value="" onChange={(v) => { if (v) list.add({ screen: v, width: "half" }) }} options={[{ value: "", label: "Add a block" }, ...options]} />
      ) : null}
    </section>
  )
}
