// The most that one run and all the runs it sets off may cost together, over days.
import { useState } from "react"
import type { LimitsPayload } from "../../../../../src/flow/web/contract.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { Button } from "../../ui/button"
import { Field, Input } from "../../ui/field"
import { parseCap } from "../spending.ts"

export function ChainCap({ data, base, onSaved }: { data: LimitsPayload; /** Of the row `all`. */ base: string; onSaved: (data: LimitsPayload) => void }) {
  const flow = useFlow()
  const cap = data.chain_cost_usd
  const saved = cap === null ? "" : String(cap)
  // Until something is typed the field shows what is in the file.
  const [typed, setTyped] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const text = typed ?? saved
  const save = async (value: number | null) => {
    setBusy(true)
    setError("")
    try {
      onSaved(await flow.client.put<LimitsPayload>("/limits", { chain_cost_usd: value, base }))
      setTyped(null)
      flow.say(value === null ? "Removed the limit for a run and what it sets off." : "Saved the limit for a run and what it sets off.")
    } catch (problem) {
      const failed = problem as ApiError
      const changed = failed.code === "limits_changed"
      setError(changed ? "The file changed meanwhile, so nothing was saved. Check it, then save again." : [failed.message, failed.next].filter(Boolean).join(" "))
      if (changed) flow.refresh()
    } finally {
      setBusy(false)
    }
  }
  const press = () => {
    const value = parseCap(text)
    if (value === null) setError("Type an amount in dollars, like 5 or 2.50.")
    else void save(value)
  }
  const blocked = Boolean(flow.locked)
  return (
    <section className="of-settings-group" aria-labelledby="h-chain-cap">
      <h2 id="h-chain-cap">One run and what it sets off</h2>
      <p className="of-settings-note">A flow can start another when it ends or changes a record. This limit holds all of them together, over midnight too. {cap === null ? "There is none now." : ""}</p>
      <div className="of-cap">
        <Field label="Most to spend in all, in dollars" error={error || undefined}>
          <Input value={text} onChange={setTyped} inputMode="decimal" disabled={blocked} onEnter={() => { if (!busy && !blocked) press() }} />
        </Field>
        <div className="of-cap-actions">
          <Button small busy={busy} disabled={blocked || text === saved} title={flow.locked || undefined} label="Save the limit for a run and what it sets off" onPress={press}>Save</Button>
          {cap === null ? null : <Button small disabled={busy || blocked} title={flow.locked || undefined} label="Remove the limit for a run and what it sets off" onPress={() => void save(null)}>Remove limit</Button>}
        </div>
      </div>
    </section>
  )
}
