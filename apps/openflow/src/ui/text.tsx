import type { ReactNode } from "react"
import { Link, type Href } from "expo-router"

export type TextProps = {
  size?: 12 | 13 | 15 | 18 | 24 | 32
  weight?: 400 | 600 | 800
  tone?: "ink" | "ink2" | "running" | "waiting" | "done" | "failed"
  mono?: boolean
  lines?: number
  level?: 1 | 2 | 3
  alert?: boolean
  title?: string
  children?: ReactNode
}

export function Text({ size = 15, weight = 400, tone = "ink", mono, lines, level, alert, title, children }: TextProps) {
  const Tag = level ? (`h${level}` as "h1" | "h2" | "h3") : "span"
  const name = `of-t s${size} w${weight} c-${tone}${mono ? " mono" : ""}${lines === 1 ? " one" : lines ? " clamp" : ""}`
  return (
    <Tag className={name} title={title} role={alert ? "alert" : undefined} style={lines && lines > 1 ? { WebkitLineClamp: lines } : undefined}>
      {children}
    </Tag>
  )
}

/** Preformatted record text. Always rendered as text, never as markup. */
export function Code({ children, max = 320, label }: { children: string; max?: number; label?: string }) {
  return <pre className="of-code" aria-label={label} tabIndex={0} style={{ maxHeight: max }}>{children}</pre>
}

/** `newTab` where leaving would lose what is typed. */
export function TextLink({ href, children, label, newTab }: { href: Href; children: ReactNode; label?: string; newTab?: boolean }) {
  return <Link href={href} aria-label={label} className="of-link" {...(newTab ? { target: "_blank" } : {})}>{children}{newTab ? <span className="of-hidden"> (opens in a new tab)</span> : null}</Link>
}
