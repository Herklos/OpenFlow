// A titled block of a page, with an optional link on the title and actions beside it (docs/UI.md).
import { useId, type ReactNode } from "react"
import { Link, type Href } from "expo-router"
import "../styles/domains.css"

export function Section({ title, href, count, actions, children }: { title: string; href?: string; count?: number; actions?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section className="of-section" aria-labelledby={id}>
      <div className="of-section-head">
        <h2 id={id}>
          {href ? <Link href={href as Href} className="of-section-link">{title}</Link> : title}
          {count === undefined ? null : <span className="count"> {count}</span>}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  )
}
