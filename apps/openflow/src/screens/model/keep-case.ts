// What a step kept as a test case holds, and what the person takes out of it. Pure.
import type { CaseDraftPayload, EvalCheck } from "../../../../../src/flow/web/contract.ts"
import { query } from "../../api/client.ts"

export const caseHref = (name: string) => `/settings?section=evals&eval=${encodeURIComponent(name)}` as const
export const casePath = (run: string, node: string, name: string, omit: string[]) =>
  `/runs/${encodeURIComponent(run)}/case/${encodeURIComponent(node)}${query({ eval: name || undefined, omit: omit.join(",") || undefined })}`

/** Everything that could be in the case, from the draft with nothing taken out: a line stays in place when it is switched off. */
export function parts(first: CaseDraftPayload): { name: string; what: "input" | "answer"; value: unknown }[] {
  return [
    ...Object.entries(first.holds.inputs).filter(([name]) => !first.left_out.includes(name)).map(([name, value]) => ({ name, what: "input" as const, value })),
    ...Object.entries(first.holds.nodes ?? {}).map(([name, value]) => ({ name, what: "answer" as const, value })),
  ]
}

export const checkText = (check: EvalCheck): string => (typeof check === "string" ? check : "run" in check ? `runs: ${check.run}` : `${check.judge} is asked: ${check.ask}`)

/** The rule of the server, said before it is asked. */
export const nameError = (name: string): string =>
  (/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name) ? "" : "Use letters, digits, - and _, starting with a letter or a digit.")
