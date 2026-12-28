// A number that is a share of what a linked record holds: seats of a sitting, hours of a budget, places in a class.
import type { KindsPayload } from "../../../../src/flow/web/contract.ts"
import type { FileEditor } from "../edit/file/use-file-editor.ts"
import { isRaw, type Plain } from "../edit/model/doc.ts"
import { Setting } from "../edit/ui/controls"
import { Select } from "../ui/select"
import { exceptOf, fieldsOf, statusesOf, titleOf, type Field } from "./model.ts"
import { linksOf, numbersOf } from "./shares.ts"

export function ShareOf({ editor, field, kinds, write, problems }: {
  editor: FileEditor
  field: Field
  kinds: KindsPayload["kinds"]
  write: (path: string[], value: Plain | undefined) => void
  problems: (path: string[]) => { path: string; message: string; severity: "error" | "warning" }[]
}) {
  const at = ["fields", field.name, "share_of"]
  const share = isRaw(field.spec.share_of) ? field.spec.share_of : undefined
  const links = linksOf(fieldsOf(editor.data), kinds)
  if (!links.length && !share) return null
  const link = String(share?.link ?? "")
  const wholes = numbersOf(links.find((l) => l.name === link)?.kind, kinds)
  const left = exceptOf(share)
  const statuses = statusesOf(editor.data)
  const pick = (next: string) => {
    const whole = numbersOf(links.find((l) => l.name === next)?.kind, kinds)[0]
    write(at, next && whole ? { link: next, field: whole.name } : undefined)
  }
  const missing = link && !links.some((l) => l.name === link) ? [{ value: link, label: `${link} (not found)` }] : []
  return (
    <>
      <Setting label="It is a share of" hint="All records with the same link add up to no more than that record holds. One too many is refused, and it says what is left." problems={[...problems(at), ...problems([...at, "link"])]}>
        <Select value={link} options={[{ value: "", label: "Nothing" }, ...links.map((l) => ({ value: l.name, label: l.title })), ...missing]} onChange={pick} />
      </Setting>
      {share ? (
        <>
          <Setting label="The whole is its" problems={problems([...at, "field"])}>
            <Select value={String(share.field ?? "")} options={wholes.some((w) => w.name === share.field) ? wholes.map((w) => ({ value: w.name, label: w.title })) : [...wholes.map((w) => ({ value: w.name, label: w.title })), { value: String(share.field ?? ""), label: `${String(share.field ?? "")} (not found)` }]} onChange={(next) => write([...at, "field"], next)} />
          </Setting>
          <fieldset className="of-ed-checks">
            <legend>Records that do not count</legend>
            {[...statuses, ...left.filter((id) => !statuses.some((one) => one.id === id)).map((id) => ({ id, title: `${id} (not found)` }))].map((status) => (
              <label key={status.id}>
                <input type="checkbox" checked={left.includes(status.id)} onChange={(e) => { const next = e.target.checked ? [...left, status.id] : left.filter((id) => id !== status.id); write([...at, "except"], next.length ? next : undefined) }} />
                <span>{titleOf(status)}</span>
              </label>
            ))}
            {problems([...at, "except"]).map((p, i) => <p key={i} className="error" role="alert">{p.message}</p>)}
          </fieldset>
        </>
      ) : null}
    </>
  )
}
