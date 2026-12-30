// Who asks for a page: whoever started it, or a person with a key of their own.
import { createHash, timingSafeEqual } from "node:crypto"
import { loadConfig } from "../def/index.ts"
import { personOfKey } from "./keys.ts"

export type SignedIn = { person?: string; /** May change flows, settings and people. */ manage: boolean }

/** What only a manager does through the gestures. */
export const MANAGER_GESTURES: ReadonlySet<string> = new Set(["forget", "merge", "distinct", "kind", "eval", "eval_stop", "eval_add"])

const digest = (text: string) => createHash("sha256").update(text).digest()

/** Read again for each request: a key taken back, or a person taken out, ends at once. */
export function signedIn(root: string, token: string, person: string | undefined) {
  const expected = digest(`Bearer ${token}`)
  return (header: string): SignedIn | undefined => {
    if (timingSafeEqual(digest(header), expected)) return { manage: true, ...(person === undefined ? {} : { person }) }
    if (!header.startsWith("Bearer ")) return
    const { people } = loadConfig(root).config
    const found = people && personOfKey(root, people, header.slice("Bearer ".length))
    return found ? { person: found, manage: !!people[found]!.manage } : undefined
  }
}
