// Creating, changing, reading, finding, deleting and noting records of a kind.
import type { KindsPayload } from "../../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../../api/live.tsx"
import { plainName } from "../../../data/format.ts"
import { useResource } from "../../../api/use-resource.ts"
import { references } from "../../model/available.ts"
import { isRaw } from "../../model/doc.ts"
import { setField } from "../../model/fields.ts"
import { RECORD_ACTIONS, unused, uses } from "../../model/steps.ts"
import { Select } from "../../../ui"
import { CommonSettings } from "../common-settings"
import { asText, ChoiceSetting, LongSetting, More, NumberSetting, Setting, TextSetting, type Bound } from "../controls"
import { PairsEditor } from "../lists"
import { Pick, TypedSetting } from "./parts"

const ACTIONS: Record<(typeof RECORD_ACTIONS)[number], string> = { create: "Create a record", update: "Change a record", get: "Read one record", find: "Find records", delete: "Delete a record", note: "Add a note to a record" }

export function RecordForm({ bound }: { bound: Bound }) {
  const id = bound.target.kind === "node" ? bound.target.id : ""
  const refs = references(bound.editor.model!, id)
  const { client } = useFlow()
  const kinds = useResource<KindsPayload>(client, "/kinds", "").data?.kinds ?? []
  const kind = kinds.find((k) => k.name === bound.get(["kind"]))?.def
  const action = asText(bound.get(["action"]))
  const needed = (label: string, required?: boolean) => (required && action === "create" ? `${label} (required)` : label)
  const specs = kind ? Object.entries(kind.fields).filter(([name]) => name !== "title" && name !== "status") : []
  const known = kind ? ["title", "status", ...specs.map(([name]) => name)] : []
  const written = bound.get(["fields"])
  const extra = isRaw(written) && Object.keys(written).some((name) => !known.includes(name))
  // What the new action has no use for would only be refused, so it goes with the change.
  const change = (next: string) => {
    bound.editor.apply((text) => unused(next).reduce((out, key) => setField(out, bound.target, [key], undefined), setField(text, bound.target, ["action"], next)), "Change what happens to the record")
    bound.editor.seal()
  }
  return (
    <>
      <Setting label="Action" name="action" problems={bound.problems("action")}>
        <Select value={action} options={RECORD_ACTIONS.map((a) => ({ value: a, label: ACTIONS[a] }))} onChange={change} />
      </Setting>
      <Pick bound={bound} path={["kind"]} label="Kind of record" hint="Described under .flows/kinds/." names={kinds.map((k) => ({ value: k.name, label: k.def?.title ? `${k.def.title} (${k.name})` : k.name }))} none="Choose a kind" />
      {uses(action, "record") ? <TextSetting bound={bound} path={["record"]} label="Which record" hint="Its id, such as INV-1, or a value from an earlier step." placeholder="{{ item.id }}" mono /> : null}
      {uses(action, "fields") && kind ? (
        <>
          <TypedSetting bound={bound} path={["fields", "title"]} type="string" label={needed("Title", true)} />
          <TypedSetting bound={bound} path={["fields", "status"]} type="string" label="Status" values={kind.statuses.map((s) => s.id)} />
          {specs.map(([name, spec]) => (
            <TypedSetting
              key={`${kind.name}.${name}`}
              bound={bound}
              path={["fields", name]}
              type={spec.type === "link" || spec.type === "string" ? "string" : spec.type}
              values={"enum" in spec ? spec.enum?.map(String) : undefined}
              label={needed("title" in spec && spec.title ? spec.title : plainName(name), spec.required)}
              hint={spec.type === "link" ? `The id of a record of kind ${spec.kind}.` : spec.description}
            />
          ))}
        </>
      ) : null}
      {uses(action, "fields") && (!kind || extra) ? <PairsEditor bound={bound} path={["fields"]} hide={known} title={kind ? "Other fields" : "Fields"} add="Add a field" empty="Such as title and status." base="field" /> : null}
      {uses(action, "body") ? <LongSetting bound={bound} path={["body"]} label="Text of the record" rows={4} refs={refs} hint="Markdown." /> : null}
      {uses(action, "key") ? <ChoiceSetting bound={bound} path={["key"]} label="When there is one already" options={[{ value: "", label: "Always make a new one" }, ...known.filter((name) => name !== "status").map((name) => ({ value: name, label: `Change the one with the same ${(name === "title" ? "title" : plainName(name)).toLowerCase()}` }))]} /> : null}
      {uses(action, "text") ? <LongSetting bound={bound} path={["text"]} label="Note" rows={3} refs={refs} hint="Markdown. It is added to the history of the record." /> : null}
      {uses(action, "where") ? <LongSetting bound={bound} path={["where"]} label="Only those where" rows={2} mono bare refs={[...["id", "title", "status", "created_at", "updated_at", ...(kind ? Object.keys(kind.fields) : [])].map((name) => ({ value: `record.${name}`, hint: "" })), ...refs]} hint="An expression, such as record.status == 'approved'. Empty finds all." /> : null}
      {uses(action, "sort") ? <TextSetting bound={bound} path={["sort"]} label="Sort by" placeholder={specs[0]?.[0] ?? "created_at"} mono /> : null}
      {uses(action, "limit") ? <NumberSetting bound={bound} path={["limit"]} label="At most" placeholder="100" /> : null}
      <More><CommonSettings bound={bound} refs={refs} /></More>
    </>
  )
}
