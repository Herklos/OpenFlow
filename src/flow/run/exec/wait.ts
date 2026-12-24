import type { WaitNode } from "../../types.ts"

/** The deadline is journaled once, so a restart keeps it. */
export function waitUntil(node: WaitNode, now: number): string {
  return new Date(now + (node.duration_ms ?? 0)).toISOString()
}
