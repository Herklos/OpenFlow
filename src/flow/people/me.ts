// Who types on this command line: the person whose key is in OPENFLOW_KEY, else the one whose `login` this account is.
import { userInfo } from "node:os"
import { loadConfig } from "../def/index.ts"
import type { Gesture } from "../types.ts"
import { personOfKey } from "./keys.ts"
import type { People } from "./may.ts"

// Taken out of the environment at once: agents and scripts started from here must not answer in this name.
const key = process.env.OPENFLOW_KEY
delete process.env.OPENFLOW_KEY

export function personOfLogin(people: People | undefined): string | undefined {
  let login: string
  try { login = userInfo().username } catch { return }
  return Object.entries(people ?? {}).find(([, person]) => person.login === login)?.[0]
}

/** Undefined when nobody is known. A key that fits nobody is an error, not the owner. */
export function whoTypes(root: string, people = loadConfig(root).config.people): string | undefined {
  if (!people) return
  if (!key) return personOfLogin(people)
  const found = personOfKey(root, people, key)
  if (!found) throw new Error("the key in OPENFLOW_KEY is nobody's: openflow people key <id> makes a new one")
  return found
}

/** What the inbox takes a `by` for. */
const NAMED: ReadonlySet<Gesture["type"]> = new Set(["start", "decide", "say", "record", "import", "cancel", "pause", "resume", "retry"])

/** The gesture in the name of who typed it. */
export function signed<T extends Gesture>(root: string, gesture: T): T {
  if (!NAMED.has(gesture.type)) return gesture
  const by = whoTypes(root)
  return by === undefined ? gesture : { ...gesture, by }
}
