// What "Create a flow" writes: the smallest flow that is valid, ready to be edited.
export const NAME = /^[a-z][a-z0-9_-]{0,63}$/

export const nameFromTitle = (title: string): string =>
  title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9_]+/g, "-").replace(/^[^a-z]+/, "").replace(/-+$/, "").slice(0, 64)

export function nameProblem(name: string, existing: string[]): string {
  if (!name) return "Required"
  if (!NAME.test(name)) return "Use small letters, digits, - and _, starting with a letter"
  return existing.includes(name) ? "A flow with this name already exists" : ""
}

export const newFlowSource = (title: string): string => `version: 1
title: ${JSON.stringify(title)}
nodes:
  start:
    type: set
    values: { note: "Replace this step" }
edges: []
`
