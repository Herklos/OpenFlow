// `independent_of` and `access` as the editor shows them, in every way they can be written. Pure.
import { isRaw, type Plain } from "../../model/doc.ts"

export type AtLeast = "" | "maker" | "model"
const names = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : typeof value === "string" && value ? [value] : [])

export function readApart(value: Plain | undefined): { nodes: string[]; atLeast: AtLeast } {
  if (!isRaw(value)) return { nodes: names(value), atLeast: "" }
  return { nodes: names(value.nodes), atLeast: value.at_least === "maker" || value.at_least === "model" ? value.at_least : "" }
}

/** The short form as long as it says the same. */
export function writeApart(nodes: string[], atLeast: AtLeast): Plain | undefined {
  if (!nodes.length) return undefined
  const list = nodes.length === 1 ? nodes[0]! : nodes
  return atLeast ? { nodes: list, at_least: atLeast } : list
}

export type Access = "" | "write" | "read" | "none" | "files"

export function readAccess(value: Plain | undefined): { access: Access; files: string[] } {
  if (isRaw(value)) return { access: "files", files: names(value.files) }
  return { access: value === "write" || value === "read" || value === "none" ? value : "", files: [] }
}
