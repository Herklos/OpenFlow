// Where the keyboard goes when it leaves the panel beside the graph: to the stop the panel is about, or to the graph.
import type { KeyboardEvent } from "react"

export const stopOf = (root: ParentNode | null, id: string) => root?.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`)

export function focusStop(id: string) {
  const stage = document.querySelector<HTMLElement>(".of-stage")
  const to = (id && stopOf(stage, id)) || stage
  to?.focus()
}

/** Escape in a field only leaves the field, so that nothing typed is lost with the panel. Anywhere else it closes the panel. */
export const panelKeys = (id: string, close: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Escape" || e.defaultPrevented || (e.target as HTMLElement).closest('[role="dialog"], [role="menu"]')) return
  e.preventDefault()
  const typing = (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")
  focusStop(id)
  if (!typing) close()
}
