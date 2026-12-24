import type { ReactNode } from "react"

type Props = { children: ReactNode; gap?: number; grow?: boolean }

export function Row({ children, gap = 8, wrap, align = "center", justify = "start", grow }: Props & { wrap?: boolean; align?: "start" | "center" | "end" | "baseline"; justify?: "start" | "end" | "between" }) {
  const flex = (v: string) => (v === "start" || v === "end" ? `flex-${v}` : v === "between" ? "space-between" : v)
  return <div className={`of-row${grow ? " grow" : ""}`} style={{ gap, flexWrap: wrap ? "wrap" : "nowrap", alignItems: flex(align), justifyContent: flex(justify) }}>{children}</div>
}

export function Stack({ children, gap = 8, grow }: Props) {
  return <div className={`of-stack${grow ? " grow" : ""}`} style={{ gap }}>{children}</div>
}
