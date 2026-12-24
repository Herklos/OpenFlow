// Requests that stay on the page while they are open. Pure.
import type { NeedItem } from "../../../../../src/flow/web/contract.ts"

const same = (a: NeedItem, b: NeedItem): boolean => a.run === b.run && a.node === b.node && a.index === b.index

/** A request that comes back keeps the time it was first seen with, so a list takes it for the same one. */
export function withHeld(needs: NeedItem[], held: NeedItem[]): NeedItem[] {
  if (!held.length) return needs
  const kept = needs.map((need) => {
    const first = held.find((h) => same(h, need))
    return first ? { ...need, request: { ...need.request, since: first.request.since } } : need
  })
  return [...kept, ...held.filter((h, i) => !needs.some((need) => same(need, h)) && held.findIndex((other) => same(other, h)) === i)]
}
