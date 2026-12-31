// What becomes of an agent at work when a cap is reached, for the whole project.
import { useState } from "react"
import type { LimitsPayload } from "../../../../../src/flow/web/contract.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { Field } from "../../ui/field"
import { Select } from "../../ui/select"
import { ON_OVER, warnAt, warnOptions } from "../spending.ts"

export function AtCap({ data, base, onSaved }: { data: LimitsPayload; /** Of the row `all`. */ base: string; onSaved: (data: LimitsPayload) => void }) {
  const flow = useFlow()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const warn = warnAt(data)
  const save = async (change: { on_over: string } | { warn_at: number }, done: string) => {
    setBusy(true)
    setError("")
    try {
      onSaved(await flow.client.put<LimitsPayload>("/limits", { ...change, base }))
      flow.say(done)
    } catch (problem) {
      const failed = problem as ApiError
      const changed = failed.code === "limits_changed"
      setError(changed ? "The file changed meanwhile, so nothing was saved. Choose again." : [failed.message, failed.next].filter(Boolean).join(" "))
      if (changed) flow.refresh()
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="of-settings-group" aria-labelledby="h-at-cap">
      <h2 id="h-at-cap">When a cap is reached</h2>
      <p className="of-settings-note">The run pauses either way. A flow can say otherwise in its own settings.</p>
      <Field label="An agent at work" error={error || undefined} hint={data.on_over === "stop" ? "It goes on from where it was when the run is resumed." : "What it still spends goes over the cap."}>
        <Select value={data.on_over} options={ON_OVER} disabled={busy || Boolean(flow.locked)} onChange={(value) => void save({ on_over: value }, "Saved what happens when a cap is reached.")} />
      </Field>
      {warn === undefined ? null : (
        <Field label="Tell me before that" hint="Once a day for each cap, to the addresses that get notifications.">
          <Select value={String(warn)} options={warnOptions(warn)} disabled={busy || Boolean(flow.locked)} onChange={(value) => void save({ warn_at: Number(value) }, "Saved when you are told.")} />
        </Field>
      )}
      {flow.locked ? <p className="of-settings-note">{flow.locked}</p> : null}
    </section>
  )
}
