import { useFlow } from "../api/live.tsx"
import { CopyLine } from "./kit/copy-line"
import { Disclosure } from "./kit/disclosure"
import { FlowLinks } from "./kit/flow-links"
import { StateWord } from "./kit/state-word"
import { ModelTable } from "./model-table"
import { nextStep, providerLine, providerState, type Offer } from "./providers.ts"

function SignIn({ provider }: { provider: Offer }) {
  const step = nextStep(provider)
  return (
    <div className="of-next">
      <p>{step.say}</p>
      {step.copy ? <CopyLine text={step.copy} label={`${step.label} for ${provider.name}`} /> : null}
    </div>
  )
}

export function ProviderRow({ provider }: { provider: Offer }) {
  const { suspended } = useFlow()
  const state = providerState(provider, suspended.find((s) => s.provider === provider.id))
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
      {!provider.signed_in && !needed ? <SignIn provider={provider} /> : null}
      {provider.flows.length ? <FlowLinks flows={provider.flows.map((name) => ({ flow: name }))} /> : null}
      <ModelTable provider={provider.name} models={provider.models} />
    </Disclosure>
  )
}
