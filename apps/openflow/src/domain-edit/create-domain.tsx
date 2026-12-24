// "Create a domain": a title, a name and its flows. It writes a valid file and opens the editor.
import { useState } from "react"
import { useRouter } from "expo-router"
import type { DomainsPayload, FlowsPayload, SaveDomainBody } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { nameFromTitle, NAME } from "../model/new-flow.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Field, Input } from "../ui/field"
import { Row, Stack } from "../ui/row"
import { Text } from "../ui/text"
import { FlowPicker } from "./flow-picker"
import { newDomain } from "./model.ts"

function Form({ onClose }: { onClose: () => void }) {
  const app = useFlow()
  const router = useRouter()
  const flows = useResource<FlowsPayload>(app.client, "/flows", "")
  const domains = useResource<DomainsPayload>(app.client, "/domains", "")
  const [title, setTitle] = useState("")
  const [own, setOwn] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string[]>([])
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const name = own ?? nameFromTitle(title)
  const problem = !name ? "Required"
    : !NAME.test(name) ? "Use small letters, digits, - and _, starting with a letter"
    : domains.data?.domains.some((d) => d.name === name) ? "A domain with this name already exists" : ""
  const create = async () => {
    setTried(true)
    // Without the list of names, a save could overwrite nothing but would fail with a puzzling message.
    if (problem || !title.trim() || !chosen.length || app.blocked) return
    setBusy(true)
    setError("")
    try {
      const body: SaveDomainBody = { source: newDomain(title.trim(), chosen) }
      await app.client.put(`/domains/${encodeURIComponent(name)}`, body)
      app.say(`Created ${name}.`)
      app.refresh()
      onClose()
      router.push(`/domain?name=${encodeURIComponent(name)}&edit=1`)
    } catch (failure) {
      setError((failure as ApiError).message)
      setBusy(false)
    }
  }
  return (
    <Stack gap={16}>
      <Field label="Title" error={tried && !title.trim() ? "Required" : undefined}>
        <Input value={title} onChange={setTitle} autoFocus placeholder="Customer support" onEnter={() => { void create() }} />
      </Field>
      <Field label="Name" hint={`Saved as .flows/domains/${name || "name"}.yaml`} error={tried || own !== null ? problem || undefined : undefined}>
        <Input value={name} onChange={setOwn} mono onEnter={() => { void create() }} />
      </Field>
      <fieldset className="of-fieldset">
        <legend>Flows</legend>
        <FlowPicker flows={flows.data?.flows ?? []} chosen={chosen} onChange={setChosen} />
        {tried && !chosen.length ? <Text size={13} tone="failed" alert>Pick at least one flow.</Text> : null}
      </fieldset>
      {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
      {app.blocked ? <Text size={13} tone="ink2">{app.blocked}</Text> : null}
      <Row justify="end">
        <Button kind="quiet" onPress={onClose}>Cancel</Button>
        <Button kind="primary" busy={busy} disabled={Boolean(app.blocked)} onPress={() => { void create() }}>Create domain</Button>
      </Row>
    </Stack>
  )
}

export function CreateDomain({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Create a domain" testID="create-domain">
      <Form onClose={onClose} />
    </Dialog>
  )
}
