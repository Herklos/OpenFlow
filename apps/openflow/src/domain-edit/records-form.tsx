// A records screen: the kind it shows, how, and which fields.
import type { KindsPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { CheckList } from "../edit/ui/controls"
import { fieldTitle, isLink, kindTitle } from "../records/model/records.ts"
import { ExprField, problemsAt, SelectField, textAt, TextField, write } from "./fields"
import { listOf, valueAt, type Path } from "./model.ts"
import type { DomainEditor } from "./use-domain-editor.ts"

const VIEWS = [{ value: "", label: "Table" }, { value: "board", label: "Board" }, { value: "calendar", label: "Calendar" }, { value: "tree", label: "Tree" }]

export function RecordsForm({ editor, path }: { editor: DomainEditor; path: Path }) {
  const { client } = useFlow()
  const kinds = useResource<KindsPayload>(client, "/kinds", "").data?.kinds ?? []
  const at = (key: string) => [...path, key]
  const kind = kinds.find((k) => k.name === textAt(editor, at("kind")))?.def
  const view = textAt(editor, at("view"))
  const fields = Object.entries(kind?.fields ?? {})
  const option = (names: string[], first: string) => [{ value: "", label: first }, ...names.map((name) => ({ value: name, label: fieldTitle(kind!, name) }))]
  const links = fields.filter(([, spec]) => isLink(spec) && spec.kind === kind?.name).map(([name]) => name)
  const groups = fields.filter(([, spec]) => (isLink(spec) ? !spec.many : spec.type !== "json" && spec.format !== "markdown" && spec.format !== "multiline")).map(([name]) => name)
  const dates = fields.filter(([, spec]) => !isLink(spec) && (spec.format === "date" || spec.format === "datetime")).map(([name]) => name)
  return (
    <>
      {kinds.length
        ? <SelectField editor={editor} path={at("kind")} label="Kind of record" options={[{ value: "", label: "Choose a kind" }, ...kinds.map((k) => ({ value: k.name, label: k.def ? kindTitle(k.def) : k.name }))]} />
        : <TextField editor={editor} path={at("kind")} label="Kind of record" placeholder="invoice" mono />}
      <SelectField editor={editor} path={at("view")} label="Shown as" options={VIEWS} />
      {kind && view === "board" ? <SelectField editor={editor} path={at("group_by")} label="A column for each" options={option(groups, "Status")} /> : null}
      {kind && view === "tree" ? <SelectField editor={editor} path={at("group_by")} label="Placed under" options={option(links, links.length ? "Its first link to the same kind" : "This kind has no link to itself")} /> : null}
      {kind && view === "calendar" ? <SelectField editor={editor} path={at("date_field")} label="Day of a record" options={option(dates, "The day it was created")} /> : null}
      {kind ? <CheckList label="Fields shown (none means all)" name="columns" options={fields.map(([name]) => name)} chosen={listOf(valueAt(editor.data, at("columns")))} empty="" problems={problemsAt(editor, at("columns"))} onChange={(next) => write(editor, at("columns"), next)} /> : null}
      <ExprField editor={editor} path={at("where")} label="Only those where" placeholder="record.status != 'paid'" from="the record" refs={["id", "title", "status", "created_at", "updated_at", ...fields.map(([name]) => name)].map((name) => ({ value: `record.${name}`, hint: "" }))} />
    </>
  )
}
