// The domain's declared color, only ever as a small square beside its name (a hue elsewhere means run state).
import "../styles/domains.css"

export function DomainMark({ color }: { color?: string }) {
  return <span className="of-domain-mark" aria-hidden="true" style={color ? { backgroundColor: color } : undefined} />
}
