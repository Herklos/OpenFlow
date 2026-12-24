import { TextLink } from "../../ui/text"
import { flowHref } from "../../views/model/screens.ts"

export function FlowLinks({ flows }: { flows: { flow: string; title?: string }[] }) {
  if (!flows.length) return <p className="of-used">Not used by any flow.</p>
  return (
    <div className="of-used">
      <span>Used by</span>
      <ul>{flows.map((f) => <li key={f.flow}><TextLink href={flowHref(f.flow)}>{f.title ?? f.flow}</TextLink></li>)}</ul>
    </div>
  )
}
