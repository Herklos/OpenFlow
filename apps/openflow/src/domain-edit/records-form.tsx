// A records screen: the kind it shows, how, and which fields. Figures use the same kind and filter fields.
import type { KindDef } from "../../../../src/flow/types.ts"
import type { KindsPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { CheckList } from "../edit/ui/controls"
import { fieldTitle, isLink, kindTitle } from "../records/model/records.ts"
import { ExprField, problemsAt, SelectField, textAt, TextField, write, type Where } from "../edit/file/fields"
import { listOf, valueAt, type Path } from "./model.ts"
import type { FileEditor } from "../edit/file/use-file-editor.ts"

export function useKind({ editor, path }: Where) {
  const { client } = useFlow()
  const kinds = useResource<KindsPayload>(client, "/kinds", "").data?.kinds ?? []
  const kind = kinds.find((k) => k.name === textAt(editor, [...path, "kind"]))?.def
  return { kinds, kind, fields: Object.entries(kind?.fields ?? {}) }
}

export function KindField({ editor, path, kinds }: Where & { kinds: KindsPayload["kinds"] }) {
  const at = [...path, "kind"]
  return kinds.length
    ? <SelectField editor={editor} path={at} label="Kind of record" options={[{ value: "", label: "Choose a kind" }, ...kinds.map((k) => ({ value: k.name, label: k.def ? kindTitle(k.def) : k.name }))]} />
    : <TextField editor={editor} path={at} label="Kind of record" placeholder="invoice" mono />
}

export const dateFields = (kind: KindDef): string[] => Object.entries(kind.fields)
  .filter(([, spec]) => !isLink(spec) && (spec.format === "date" || spec.format === "datetime")).map(([name]) => name)

export function WhereField({ editor, path, kind, label, placeholder }: Where & { kind: KindDef | undefined; label: string; placeholder: string }) {
  const names = ["id", "title", "status", "created_at", "updated_at", ...Object.keys(kind?.fields ?? {})]
  return <ExprField editor={editor} path={[...path, "where"]} label={label} placeholder={placeholder} from="the record" refs={names.map((name) => ({ value: `record.${name}`, hint: "" }))} />
}

const VIEWS = [{ value: "", label: "Table" }, { value: "board", label: "Board" }, { value: "calendar", label: "Calendar" }, { value: "tree", label: "Tree" }]

export function RecordsForm({ editor, path }: { editor: FileEditor; path: Path }) {
  const at = (key: string) => [...path, key]
  const { kinds, kind, fields } = useKind({ editor, path })
  const view = textAt(editor, at("view"))
  const option = (names: string[], first: string) => [{ value: "", label: first }, ...names.map((name) => ({ value: name, label: fieldTitle(kind!, name) }))]
  const links = fields.filter(([, spec]) => isLink(spec) && spec.kind === kind?.name).map(([name]) => name)
  const groups = fields.filter(([, spec]) => (isLink(spec) ? !spec.many : spec.type !== "json" && spec.format !== "markdown" && spec.format !== "multiline")).map(([name]) => name)
  const dates = kind ? dateFields(kind) : []
  return (
    <>
      <KindField editor={editor} path={path} kinds={kinds} />
      <SelectField editor={editor} path={at("view")} label="Shown as" options={VIEWS} />
      {kind && view === "board" ? <SelectField editor={editor} path={at("group_by")} label="A column for each" options={option(groups, "Status")} /> : null}
      {kind && view === "tree" ? <SelectField editor={editor} path={at("group_by")} label="Placed under" options={option(links, links.length ? "Its first link to the same kind" : "This kind has no link to itself")} /> : null}
      {kind && view === "calendar" ? <SelectField editor={editor} path={at("date_field")} label={textAt(editor, at("until")) ? "First day of a record" : "Day of a record"} options={option(dates, "The day it was created")} /> : null}
      {kind && view === "calendar" && dates.length ? <SelectField editor={editor} path={at("until")} label="Lasts to" options={option(dates, "One day only")} /> : null}
      {kind ? <CheckList label="Fields shown (none means all)" name="columns" options={fields.map(([name]) => name)} chosen={listOf(valueAt(editor.data, at("columns")))} empty="" problems={problemsAt(editor, at("columns"))} onChange={(next) => write(editor, at("columns"), next)} /> : null}
      <WhereField editor={editor} path={path} kind={kind} label="Only those where" placeholder="record.status != 'paid'" />
    </>
  )
}
