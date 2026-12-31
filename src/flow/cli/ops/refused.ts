// Starts a trigger did not make, for `needs` and `status`, with the command that makes them.
import { shellQuote } from "../../def/template.ts"
import { refusedStarts } from "../../host/triggers/refused.ts"
import type { RefusedStart } from "../../web/contract.ts"

const PLAIN = /^[\w@%+=:,./-]+$/

export function startCommand({ flow, inputs }: RefusedStart): string {
  return ["openflow run", flow, ...Object.entries(inputs).filter(([, value]) => value !== null).map(([name, value]) => {
    const text = typeof value === "string" ? value : JSON.stringify(value)
    return `${name}=${PLAIN.test(text) ? text : shellQuote(text)}`
  })].join(" ")
}

export const refusedNeeds = (root: string): string[] => refusedStarts(root).map((one) =>
  `${one.flow} was not started${one.record ? ` for ${one.record}` : ""} ${one.after ? `after ${one.after}` : `by its ${one.trigger} trigger`}: ${one.why}\n  > ${startCommand(one)}\n  not wanted: openflow needs --leave ${one.flow}`)
