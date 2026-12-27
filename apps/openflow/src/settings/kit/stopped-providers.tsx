// Providers that stopped working and that no run uses until a person has seen to them.
import { useState } from "react"
import type { SuspendedProvider } from "../../../../../src/flow/web/contract.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { dateText } from "../../data/format.ts"
import { Button } from "../../ui/button"
import { StateWord } from "./state-word"
import "../../styles/settings.css"

const REASONS: Record<string, string> = { auth: "Sign in to it again, then let runs use it. If its key is set in the environment of openflow, correct it there and start openflow again first.", quota: "Check your account with it, then let runs use it." }

function Stopped({ stopped }: { stopped: SuspendedProvider }) {
  const flow = useFlow()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const { provider } = stopped
  const resume = async () => {
    setBusy(true)
    setError("")
    try {
      await flow.client.post(`/providers/${encodeURIComponent(provider)}/resume`, {})
      flow.say(`Runs use ${provider} again.`)
      flow.refresh()
    } catch (problem) {
      setError((problem as ApiError).message)
    }
    setBusy(false)
  }
  return (
    <li className="of-stopped">
      <div>
        <p className="title">{provider} <StateWord mark="failed" word="Stopped" /></p>
        <p>{stopped.message}</p>
        <p className="more">{REASONS[stopped.code] ?? "See to it, then let runs use it."} Runs that need it wait since {dateText(stopped.since, "datetime")}.</p>
        {error ? <p className="wrong" role="alert">{error}</p> : null}
      </div>
      <Button busy={busy} disabled={Boolean(flow.blocked)} title={flow.blocked || undefined} onPress={() => { void resume() }}>Use {provider} again</Button>
    </li>
  )
}

export function StoppedProviders({ only }: { only?: string[] }) {
  const { suspended } = useFlow()
  const shown = suspended.filter((s) => !only || only.includes(s.provider))
  if (!shown.length) return null
  return <ul className="of-list" aria-label="Providers that stopped">{shown.map((s) => <Stopped key={s.provider} stopped={s} />)}</ul>
}
