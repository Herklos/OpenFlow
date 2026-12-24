import { useEffect, useState } from "react"
import type { Problem } from "../../../../src/flow/types.ts"
import type { FlowPayload, SaveFlowBody, ValidateBody, ValidatePayload } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { plural } from "../model/format.ts"
import { Banner, Problems } from "../ui/banner"
import { Button } from "../ui/button"
import { TextArea } from "../ui/field"
import { Row } from "../ui/row"
import { Text } from "../ui/text"

export type Draft = { source: string; base: string; original: string }

export function YamlTab({ name, payload, draft, setDraft }: { name: string; payload: FlowPayload; draft: Draft | null; setDraft: (draft: Draft | null) => void }) {
  const flow = useFlow()
  const [checked, setChecked] = useState<{ source: string; problems: Problem[] } | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState("")
  const [conflict, setConflict] = useState(false)
  const current = draft ?? { source: payload.source, base: payload.flow.hash, original: payload.source }
  const dirty = current.source !== current.original
  const stale = dirty && payload.flow.hash !== current.base
  useEffect(() => { if (!stale) setConflict(false) }, [stale])
  const problems = checked && checked.source === current.source ? checked.problems : dirty ? [] : payload.flow.problems
  const call = async (what: string, job: () => Promise<void>) => {
    setBusy(what)
    setError("")
    try { await job() } catch (failure) {
      const problem = failure as ApiError
      if (problem.code === "flow_changed") { setConflict(true); flow.refresh() }
      else {
        setError(problem.message)
        if (problem.problems.length) setChecked({ source: current.source, problems: problem.problems })
      }
    } finally { setBusy("") }
  }
  const validate = () => call("validate", async () => {
    const body: ValidateBody = { name, source: current.source }
    const result = await flow.client.post<ValidatePayload>("/validate", body)
    setChecked({ source: current.source, problems: result.flow.problems })
    if (!result.flow.problems.length) flow.say("Valid: no problems found.")
  })
  const save = (base: string) => call("save", async () => {
    const body: SaveFlowBody = { source: current.source, base_hash: base }
    await flow.client.put(`/flows/${encodeURIComponent(name)}`, body)
    setDraft(null)
    setConflict(false)
    flow.say("Saved. Runs already in progress keep the version they started with.")
    flow.refresh()
  })
  return (
    <div className="of-page">
      <div className="of-column wide of-yaml">
        {conflict || stale ? <Banner tone="waiting">This file changed on disk after you started editing. Load the new version to see it, or overwrite it with yours.</Banner> : null}
        <Row wrap>
          {conflict || stale ? (
            <>
              <Button onPress={() => { setDraft(null); setConflict(false); setChecked(null) }}>Load new version</Button>
              <Button kind="danger" disabled={Boolean(flow.blocked)} busy={busy === "save"} onPress={() => { void save(payload.flow.hash) }}>Overwrite</Button>
            </>
          ) : (
            <Button kind="primary" disabled={Boolean(flow.blocked) || !dirty} busy={busy === "save"} onPress={() => { void save(current.base) }}>Save</Button>
          )}
          <Button busy={busy === "validate"} onPress={() => { void validate() }}>Validate</Button>
          {dirty && !conflict && !stale ? <Button kind="quiet" onPress={() => { setDraft(null); setChecked(null) }}>Discard changes</Button> : null}
          <Text size={13} tone="ink2">{flow.blocked || (dirty ? "Unsaved changes" : "Saved")}</Text>
        </Row>
        {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
        {checked && checked.source === current.source && !checked.problems.length ? <Text size={13} tone="done">Valid: no problems found.</Text> : null}
        {problems.length ? <Text size={13} weight={600}>{plural(problems.length, "problem")}</Text> : null}
        <Problems problems={problems} />
        <TextArea value={current.source} onChange={(source) => setDraft({ ...current, source })} label={`YAML of ${name}`} rows={current.source.split("\n").length + 1} readOnly={Boolean(flow.blocked)} mono />
      </div>
    </div>
  )
}
