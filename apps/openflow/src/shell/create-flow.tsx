import { useState } from "react"
import { useRouter } from "expo-router"
import type { FlowsPayload, SaveFlowBody } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { nameFromTitle, nameProblem, newFlowSource } from "../model/new-flow.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Field, Input } from "../ui/field"
import { Row, Stack } from "../ui/row"
import { Text } from "../ui/text"

function Form({ onClose }: { onClose: () => void }) {
  const flow = useFlow()
  const router = useRouter()
  const found = useResource<FlowsPayload>(flow.client, "/flows", "")
  const [title, setTitle] = useState("")
  const [own, setOwn] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const name = own ?? nameFromTitle(title)
  const problem = nameProblem(name, found.data?.flows.map((f) => f.name) ?? [])
  const create = async () => {
    setTried(true)
    if (problem || !title.trim() || flow.blocked) return
    setBusy(true)
    setError("")
    try {
      const body: SaveFlowBody = { source: newFlowSource(title.trim()) }
      await flow.client.put(`/flows/${encodeURIComponent(name)}`, body)
      flow.say(`Created ${name}.`)
      flow.refresh()
      onClose()
      router.push(`/flow?name=${encodeURIComponent(name)}&edit=1`)
    } catch (failure) {
      setError((failure as ApiError).message)
      setBusy(false)
    }
  }
  return (
    <Stack gap={16}>
      <Field label="Title" error={tried && !title.trim() ? "Required" : undefined}>
        <Input value={title} onChange={setTitle} autoFocus placeholder="Review a pull request" onEnter={() => { void create() }} />
      </Field>
      <Field label="Name" hint={`Saved as .flows/flows/${name || "name"}.yaml`} error={tried || own !== null ? problem || undefined : undefined}>
        <Input value={name} onChange={setOwn} mono onEnter={() => { void create() }} />
      </Field>
      {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
      {flow.blocked ? <Text size={13} tone="ink2">{flow.blocked}</Text> : null}
      <Row justify="end">
        <Button kind="quiet" onPress={onClose}>Cancel</Button>
        <Button kind="primary" busy={busy} disabled={Boolean(flow.blocked)} onPress={() => { void create() }}>Create flow</Button>
      </Row>
    </Stack>
  )
}

export function CreateFlow({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Create a flow" testID="create-flow">
      <Form onClose={onClose} />
    </Dialog>
  )
}
