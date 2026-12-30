// Reading and changing files, and searching knowledge.
import { useState } from "react"
import { Segmented, Select } from "../../../ui"
import { references } from "../../model/available.ts"
import { setField } from "../../model/fields.ts"
import { FILE_ACTIONS, fileUnused, fileUses } from "../../model/steps.ts"
import type { Lookups } from "../agent-form"
import { Workspace } from "../workspace"
import { CommonSettings } from "../common-settings"
import { asText, CheckList, ChoiceSetting, ListSetting, LongSetting, More, NumberSetting, Setting, SwitchSetting, TextSetting, type Bound } from "../controls"
import { ShapeEditor } from "../lists"
import { BodySetting } from "./parts"

const ACTIONS: Record<(typeof FILE_ACTIONS)[number], string> = { read: "Read", write: "Write, replacing what is there", append: "Add at the end", list: "List", move: "Move", copy: "Copy" }
const READ_FORMATS = [{ value: "pdf", label: "PDF" }, { value: "docx", label: "Word document" }, { value: "odt", label: "OpenDocument text" }, { value: "xlsx", label: "Excel workbook" }, { value: "image", label: "Picture" }, { value: "eml", label: "Email" }, { value: "ics", label: "Calendar" }]
const WRITE_FORMATS = [{ value: "docx", label: "Word document, from Markdown" }, { value: "pdf", label: "PDF, from Markdown" }, { value: "html", label: "Web page, from Markdown" }, { value: "eml", label: "Email, saved and not sent" }, { value: "ics", label: "Calendar" }]
const FORMATS = [{ value: "", label: "By the name of the file" }, { value: "text", label: "Text" }, { value: "markdown", label: "Markdown" }, { value: "csv", label: "Table (CSV)" }, { value: "json", label: "JSON" }, { value: "yaml", label: "YAML" }]
const refsOf = (bound: Bound) => references(bound.editor.model!, bound.target.kind === "node" ? bound.target.id : "")

export function FileForm({ bound }: { bound: Bound }) {
  const refs = refsOf(bound)
  const action = asText(bound.get(["action"]))
  const [many, setMany] = useState(bound.get(["glob"]) !== undefined)
  const several = many && fileUses(action, "glob")
  const change = (next: string) => {
    bound.editor.apply((text) => fileUnused(next).reduce((out, key) => setField(out, bound.target, [key], undefined), setField(text, bound.target, ["action"], next)), "Change what happens to the file")
    bound.editor.seal()
  }
  // One file or a pattern, never both: typing in one removes the other.
  const only = (keep: "path" | "glob"): Bound => ({
    ...bound,
    set: (path, value) => { bound.editor.apply((text) => setField(setField(text, bound.target, [keep === "path" ? "glob" : "path"], undefined), bound.target, path, value), "Edit the path", `${keep}:${bound.target.kind === "node" ? bound.target.id : ""}`) },
  })
  const document = asText(bound.get(["format"])) || (/\.(docx|pdf)$/i.exec(asText(bound.get(["path"])))?.[1]?.toLowerCase() ?? "")
  const table = asText(bound.get(["format"])) === "csv" || /\.(csv|tsv)$/i.test(asText(bound.get([several ? "glob" : "path"])))
  return (
    <>
      <Setting label="Action" name="action" problems={bound.problems("action")}><Select value={action} options={FILE_ACTIONS.map((a) => ({ value: a, label: ACTIONS[a] }))} onChange={change} /></Setting>
      {fileUses(action, "glob") ? <Segmented label="Which files" value={several ? "glob" : "path"} onChange={(next) => setMany(next === "glob")} options={[{ value: "path", label: action === "list" ? "A folder" : "One file" }, { value: "glob", label: "All that match" }]} /> : null}
      {several
        ? <LongSetting bound={only("glob")} path={["glob"]} label="Pattern" rows={2} mono refs={refs} hint="Such as inbox/*.csv. * is any name, ** any folder." />
        : <LongSetting bound={only("path")} path={["path"]} label={action === "list" ? "Folder" : "File"} rows={2} mono refs={refs} hint="From the project folder." />}
      {fileUses(action, "to") ? <LongSetting bound={bound} path={["to"]} label={action === "copy" ? "Copy to" : "Move to"} rows={2} mono refs={refs} hint="A folder ends with a slash, such as done/. A file that is there is never replaced." /> : null}
      {fileUses(action, "content") ? <BodySetting bound={bound} path={["content"]} label="Content" hint="Text, or a value from an earlier step such as {{ nodes.rows.output }}. A mail takes to, subject, text and attachments." /> : null}
      {fileUses(action, "format") ? <ChoiceSetting bound={bound} path={["format"]} label="Kind of file" options={[...FORMATS, ...(action === "read" ? READ_FORMATS : action === "write" ? WRITE_FORMATS : [])]} /> : null}
      {action === "write" && ["docx", "pdf", "html"].includes(document) ? <TextSetting bound={bound} path={["template"]} label="Take its look from" placeholder={document === "html" ? "templates/letter.css" : "templates/letter.docx"} hint={document === "html" ? "A stylesheet in the project." : "A Word document in the project whose styles are used."} mono /> : null}
      {table && action === "read" ? <ListSetting bound={bound} path={["columns"]} label="Columns to read" hint="Names, separated by commas. Empty reads all. Types are set in the YAML tab." /> : null}
      {action === "read" && !table ? <ShapeEditor bound={bound} path={["output"]} title="Check what is read" /> : null}
      <More>
        {table ? <><SwitchSetting bound={bound} path={["header"]} label="The first line has the names" fallback /><TextSetting bound={bound} path={["delimiter"]} label="Between cells" placeholder="Found by itself" mono /></> : null}
        <Workspace bound={bound} />
        <CommonSettings bound={bound} refs={refs} />
      </More>
    </>
  )
}

export function SearchForm({ bound, lookups }: { bound: Bound; lookups: Lookups }) {
  const value = bound.get(["in"])
  const chosen = Array.isArray(value) ? value.map(String) : value === undefined ? [] : [asText(value)]
  return (
    <>
      <CheckList label="Search in" name="in" options={lookups.knowledge} chosen={chosen} problems={bound.problems("in")} empty="This project has no knowledge sources. Add them in Settings, under Knowledge." onChange={(next) => bound.set(["in"], next, "Change where to search")} />
      <LongSetting bound={bound} path={["query"]} label="Words to look for" rows={3} refs={refsOf(bound)} hint="It finds these words, not other ways to say them." />
      <NumberSetting bound={bound} path={["limit"]} label="Passages at most" placeholder="5" />
      <More>
        <NumberSetting bound={bound} path={["max_chars"]} label="Characters at most" />
        <CommonSettings bound={bound} refs={refsOf(bound)} />
      </More>
    </>
  )
}
