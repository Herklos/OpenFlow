import { Link } from "expo-router"
import type { ConnectorState, ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { plural } from "../model/format.ts"
import { Empty } from "../ui/banner"
import { StatusMark } from "../ui/status"
import { byKind, flowHref, KIND_NAMES, problemsFirst, STATE_LOOK } from "./model/screens.ts"
import "../styles/settings.css"

function State({ state }: { state: ConnectorState }) {
  const look = STATE_LOOK[state]
  return <span className={`of-conn-state ${state}`}><StatusMark status={look.mark} /><span>{look.word}</span></span>
}

export function ConnectorsView({ screen }: { screen: Extract<ScreenPayload, { type: "connectors" }> }) {
  if (!screen.items.length) return <div className="of-view-scroll"><div className="of-column"><Empty title="No flows to check" /></div></div>
  return (
    <div className="of-view-scroll">
      <div className="of-column">
        {problemsFirst(screen.items).map((flow) => (
          <section key={flow.flow} className="of-conn" aria-label={flow.title ?? flow.flow}>
            <header>
              <h2><Link href={flowHref(flow.flow)}>{flow.title ?? flow.flow}</Link></h2>
              {flow.note ? <p>{flow.note}</p> : null}
              <State state={flow.state} />
            </header>
            {flow.items.length ? byKind(flow.items).map((group) => (
              <div key={group.kind} className="of-conn-kind">
                <h3>{KIND_NAMES[group.kind]}</h3>
                <ul>
                  {group.items.map((item) => (
                    <li key={item.name}>
                      <State state={item.state} />
                      <span className="what">
                        <span className="name">{item.kind === "provider" ? <Link href="/settings?section=providers" className="of-link" aria-label={`${item.name}, provider settings`}>{item.name}</Link> : item.name}</span>
                        {item.note ? <span className="note">{item.note}</span> : null}
                        {item.models?.length ? <span>{item.models.length > 1 ? "Models" : "Model"} {item.models.join("; ")}</span> : null}
                        {item.nodes.length ? <span>Used by {item.nodes.length > 3 ? plural(item.nodes.length, "step") : item.nodes.join(", ")}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )) : <p className="of-conn-none">Uses nothing outside its own file.</p>}
          </section>
        ))}
      </div>
    </div>
  )
}
