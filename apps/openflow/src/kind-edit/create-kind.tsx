// "New kind of record": a title and the start of its ids. It writes a small file and opens the editor.
import { useState } from "react"
import { useRouter } from "expo-router"
import type { KindsPayload, SaveKindBody } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { NAME } from "../model/new-flow.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Field, Input } from "../ui/field"
import { Row, Stack } from "../ui/row"
import { Text } from "../ui/text"
import { freePrefix, kindNameOf, newKind } from "./model.ts"

function Form({ kinds, onClose }: { kinds: KindsPayload["kinds"]; onClose: () => void }) {
  const app = useFlow()
  const router = useRouter()
  const [title, setTitle] = useState("")
  const [own, setOwn] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const name = own ?? kindNameOf(title)
  const problem = !name ? "Required" : !NAME.test(name) || ["check", "import", "export"].includes(name) ? "Use small letters, digits, - and _, starting with a letter" : kinds.some((k) => k.name === name) ? "There is a kind with this name already" : ""
  const create = async () => {
    setTried(true)
    if (problem || !title.trim() || app.blocked || busy) return
    setBusy(true)
    setError("")
    try {
      const body: SaveKindBody = { source: newKind(title.trim(), freePrefix(title, kinds.flatMap((k) => (k.def ? [k.def.prefix] : [])))) }
      await app.client.put(`/kinds/${encodeURIComponent(name)}`, body)
      app.say(`Created ${title.trim()}.`)
      app.refresh()
      onClose()
      router.push(`/records?kind=${encodeURIComponent(name)}&edit=1`)
    } catch (failure) {
      setError((failure as ApiError).message)
      setBusy(false)
    }
  }
  return (
    <Stack gap={16}>
      <Text size={13} tone="ink2">A kind says what its records hold and which steps they go through. You set both next.</Text>
      <Field label="Title" hint="In the plural, such as Field trips" error={tried && !title.trim() ? "Required" : undefined}><Input value={title} onChange={setTitle} autoFocus onEnter={() => { void create() }} /></Field>
      <Field label="Name of one, in files" hint={`Saved as .flows/kinds/${name || "name"}.yaml. Flows use this name, and it stays.`} error={(tried && title.trim()) || own !== null ? problem || undefined : undefined}><Input value={name} onChange={setOwn} mono onEnter={() => { void create() }} /></Field>
      {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
      {app.blocked ? <Text size={13} tone="ink2">{app.blocked}</Text> : null}
      <Row justify="end" gap={8}>
        <Button kind="quiet" onPress={onClose}>Cancel</Button>
        <Button kind="primary" busy={busy} disabled={Boolean(app.blocked)} onPress={() => { void create() }}>Create kind</Button>
      </Row>
    </Stack>
  )
}

export function CreateKind({ open, kinds, onClose }: { open: boolean; kinds: KindsPayload["kinds"]; onClose: () => void }) {
  return <Dialog open={open} onClose={onClose} title="New kind of record" testID="create-kind"><Form kinds={kinds} onClose={onClose} /></Dialog>
}
