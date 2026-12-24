// A screen as a block of a dashboard: long lists are cut, and the block links to the whole.
import type { DashboardBlock } from "../../../../../src/flow/types.ts"
import type { ScreenPayload, ScreenRef } from "../../../../../src/flow/web/contract.ts"
import { problemsFirst } from "./screens.ts"

export type Cut = { screen: ScreenPayload; cut: boolean }

const CARDS = 3
const ROWS = 8
const PERIODS = 12

export function trimScreen(screen: ScreenPayload): Cut {
  switch (screen.type) {
    case "board": {
      const columns = screen.columns.map((c) => ({ ...c, cards: [...c.cards].sort((a, b) => Number(b.waiting) - Number(a.waiting)).slice(0, CARDS) }))
      return { screen: { ...screen, columns }, cut: screen.columns.some((c) => c.count > CARDS) }
    }
    case "timeline": return { screen: { ...screen, bars: screen.bars.slice(0, ROWS) }, cut: screen.total > ROWS }
    case "table": return { screen: { ...screen, rows: screen.rows.slice(0, ROWS) }, cut: screen.total > ROWS }
    case "needs": return { screen: { ...screen, needs: screen.needs.slice(0, CARDS) }, cut: screen.needs.length > CARDS }
    case "connectors": return { screen: { ...screen, items: problemsFirst(screen.items).slice(0, CARDS) }, cut: screen.items.length > CARDS }
    case "metrics": return { screen: { ...screen, by_flow: screen.by_flow.slice(0, 5) }, cut: screen.by_flow.length > 5 }
    case "figures": {
      // The latest periods, or the first groups, which are the ones that matter most.
      const groups = screen.by?.every ? screen.groups?.slice(-PERIODS) : screen.groups?.slice(0, ROWS)
      return { screen: { ...screen, ...(groups ? { groups } : {}) }, cut: (screen.groups?.length ?? 0) > (groups?.length ?? 0) }
    }
    case "documents": return { screen: { ...screen, documents: screen.documents.slice(0, 6) }, cut: screen.total > 6 }
    default: return { screen, cut: false }
  }
}

/** Where a block's own page is. */
export function screenHref(owner: ScreenPayload["owner"], block: DashboardBlock & ScreenRef) {
  const page = owner.kind === "domain" ? "domain" : "flow"
  return `/${page}?name=${encodeURIComponent(owner.name)}&screen=${encodeURIComponent(block.screen)}` as const
}
