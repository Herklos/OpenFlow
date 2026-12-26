// .flows/records/forgotten.jsonl: which ids `records forget` removed, when and by whom. Nothing of what they held.
import { readFileSync } from "node:fs"
import { join } from "node:path"

export type ForgottenLine = { id: string; kind: string; at: string; by: string }

export const forgottenFile = (root: string) => join(root, ".flows", "records", "forgotten.jsonl")

export function forgottenIds(root: string): ForgottenLine[] {
  try {
    return readFileSync(forgottenFile(root), "utf8").split("\n").flatMap((line) => {
      try { return line ? [JSON.parse(line) as ForgottenLine] : [] } catch { return [] }
    })
  } catch { return [] }
}
