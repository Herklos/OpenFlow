// Two kinds that link, and a project that has them.
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import type { Writer } from "../../../src/flow/records/write.ts"
import { project } from "../run/helpers.ts"

export const INVOICE = `version: 1
title: Invoices
prefix: INV
statuses: [ { id: received }, { id: approved }, { id: paid, done: true } ]
fields:
  supplier: { type: string, required: true }
  amount: { type: number }
  due: { type: string }
  paid_in_cash: { type: boolean }
  order: { type: link, kind: order }
`

export const ORDER = `version: 1
prefix: ORD
statuses: [open, closed]
fields:
  total: { type: number }
  parent: { type: link, kind: order }
`

export function records(flows: Record<string, string> = {}) {
  const p = project(flows)
  p.write(".flows/kinds/invoice.yaml", INVOICE)
  p.write(".flows/kinds/order.yaml", ORDER)
  const writer = (now = "2026-03-01T10:00:00.000Z", by = "owner"): Writer => ({ root: p.root, kinds: loadKinds(p.root), by, now: new Date(now) })
  return { ...p, writer }
}
