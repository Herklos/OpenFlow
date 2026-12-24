import { useState } from "react"
import type { CatalogCheck, CatalogProvider } from "../../../../src/flow/web/contract-settings.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { dateText } from "../data/format.ts"
import { Button } from "../ui/button"
import { StatusMark } from "../ui/status"
import { CopyLine } from "./kit/copy-line"
import { Disclosure } from "./kit/disclosure"
import { FlowLinks } from "./kit/flow-links"
import { StateWord } from "./kit/state-word"
import { ModelTable } from "./model-table"
import { nextStep, providerLine, providerState } from "./providers.ts"

function SignIn({ provider }: { provider: CatalogProvider }) {
  const step = nextStep(provider)
  return (
    <div className="of-next">
      <p>{step.say}</p>
      <CopyLine text={step.copy} label={`${step.label} for ${provider.name}`} />
    </div>
  )
}

function Actions({ provider }: { provider: CatalogProvider }) {
  const flow = useFlow()
  const [busy, setBusy] = useState("")
  const [result, setResult] = useState<(CatalogCheck & { said: string }) | null>(null)
  const act = async (action: "check" | "resume") => {
    setBusy(action)
    setResult(null)
    const name = action === "check" ? "Check" : "Resume"
    try {
      const got = await flow.client.post<CatalogCheck>(`/catalog/${encodeURIComponent(provider.id)}/${action}`, {})
      setResult({ ...got, said: `${name} ${got.ok ? "passed" : "failed"}. ${got.message}` })
      flow.refresh()
    } catch (problem) {
      const failed = problem as ApiError
      setResult({ ok: false, message: failed.message, said: [`${name} failed.`, failed.message, failed.next].filter(Boolean).join(" ") })
    } finally {
      setBusy("")
    }
  }
  const off = Boolean(flow.blocked) || Boolean(busy)
  return (
    <div className="of-actions">
      <Button small busy={busy === "check"} disabled={off} title={flow.blocked || undefined} label={`Check ${provider.name}`} onPress={() => void act("check")}>Check</Button>
      {provider.suspended ? <Button small busy={busy === "resume"} disabled={off} title={flow.blocked || undefined} label={`Resume ${provider.name}`} onPress={() => void act("resume")}>Resume</Button> : null}
      <span className="of-result" role="status">
        {result ? <><StatusMark status={result.ok ? "succeeded" : "failed"} /><span>{result.said}</span></> : null}
      </span>
    </div>
  )
}

export function ProviderRow({ provider }: { provider: CatalogProvider }) {
  const state = providerState(provider)
  // What a flow needs now is said without opening the row.
  const needed = !provider.signed_in && provider.flows.length > 0
  return (
    <Disclosure
      summary={
        <>
          <span className="title">{provider.name}</span>
          <StateWord {...state} />
          <span className="sub">{providerLine(provider)}</span>
        </>
      }
      aside={needed ? <SignIn provider={provider} /> : undefined}
    >
      {provider.suspended ? (
        <p className="of-settings-note">
          Stopped since {dateText(provider.suspended.since, "datetime") ?? "earlier"}. It said: {provider.suspended.message}. Fix the account, then press Resume.
        </p>
      ) : null}
      {!provider.signed_in && !needed ? <SignIn provider={provider} /> : null}
      <Actions provider={provider} />
      {provider.flows.length ? <FlowLinks flows={provider.flows.map((name) => ({ flow: name }))} /> : null}
      <ModelTable provider={provider.name} models={provider.models} />
    </Disclosure>
  )
}
