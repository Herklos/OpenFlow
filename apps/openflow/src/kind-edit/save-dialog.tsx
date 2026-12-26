// Asked before a kind is saved when records or flows know the old names.
import { useState } from "react"
import type { KindPayload } from "../../../../src/flow/web/contract.ts"
import { plainName } from "../data/format.ts"
import { plural } from "../model/format.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Field } from "../ui/field"
import { Row, Stack } from "../ui/row"
import { Select } from "../ui/select"
import { titleOf, type Status } from "./model.ts"
import type { Plan } from "./moves.ts"

type Props = { plan: Plan; statuses: Status[]; mentions: KindPayload["mentions"]; busy: boolean; onClose: () => void; onSave: (chosen: Record<string, string>) => void }

function Ask({ plan, statuses, mentions, busy, onClose, onSave }: Props) {
  const [chosen, setChosen] = useState<Record<string, string>>(() => Object.fromEntries(plan.strays.map((s) => [s.name, statuses[0]?.id ?? ""])))
  const follow = plan.follow.filter((f) => f.count)
  const told = [...new Set([...plan.follow, ...plan.strays, ...plan.dropped].map((f) => f.name))].flatMap((name) => (mentions[name] ?? []).map((file) => ({ name, file })))
  return (
    <Stack gap={16}>
      {follow.length ? <ul className="of-plan">{follow.map((f) => <li key={`${f.part} ${f.name}`}>{plural(f.count, "record")} {f.count === 1 ? "goes" : "go"} from “{f.name}” to “{f.to}”.</li>)}</ul> : null}
      {plan.strays.map((stray) => (
        <Field key={stray.name} label={`${plural(stray.count, "record")} ${stray.count === 1 ? "is" : "are"} “${plainName(stray.name)}”, which is not in the list. Make ${stray.count === 1 ? "it" : "them"}`}>
          <Select value={chosen[stray.name] ?? ""} onChange={(next) => setChosen({ ...chosen, [stray.name]: next })} options={statuses.map((s) => ({ value: s.id, label: titleOf(s) }))} />
        </Field>
      ))}
      {plan.dropped.map((field) => <p key={field.name}>{plural(field.count, "record")} {field.count === 1 ? "has" : "have"} a value in “{plainName(field.name)}”. It stays in the files and is no longer shown.</p>)}
      {told.length ? (
        <div>
          <p>These files may use the old names. Nothing in them is changed, so look at them after saving.</p>
          <ul className="of-plan">{told.map(({ name, file }) => <li key={`${file} ${name}`}><code>{file}</code> has the word “{name}”</li>)}</ul>
        </div>
      ) : null}
      <Row justify="end" gap={8}>
        <Button kind="quiet" onPress={onClose}>Cancel</Button>
        <Button kind="primary" busy={busy} onPress={() => onSave(chosen)}>Save the kind</Button>
      </Row>
    </Stack>
  )
}

export function SaveDialog({ open, ...props }: Props & { open: boolean }) {
  return <Dialog open={open} onClose={props.onClose} title="What happens to the records" testID="save-kind">{open ? <Ask {...props} /> : null}</Dialog>
}
