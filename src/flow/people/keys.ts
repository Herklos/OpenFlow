// The keys people sign in with. Only their hashes are kept: a key is shown once, when it is made.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { People } from "./may.ts"

type Kept = Record<string, { hash: string; made: string }>

const file = (root: string) => join(root, ".flows", "state", "people.json")
const digest = (text: string) => createHash("sha256").update(text).digest()

export function keysMade(root: string): Kept {
  try { return JSON.parse(readFileSync(file(root), "utf8")) as Kept } catch { return {} }
}

function save(root: string, kept: Kept) {
  mkdirSync(join(root, ".flows", "state"), { recursive: true })
  const temp = `${file(root)}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(kept, null, 2), { mode: 0o600 })
  renameSync(temp, file(root))
}

export function makePersonKey(root: string, id: string, now = new Date()): string {
  const key = randomBytes(24).toString("base64url")
  save(root, { ...keysMade(root), [id]: { hash: digest(key).toString("hex"), made: now.toISOString() } })
  return key
}

/** False when there was none. */
export function dropPersonKey(root: string, id: string): boolean {
  const { [id]: gone, ...rest } = keysMade(root)
  if (gone) save(root, rest)
  return !!gone
}

/** The person whose key this is. One taken out of the config is nobody, whatever key they hold. */
export function personOfKey(root: string, people: People | undefined, key: string): string | undefined {
  const given = digest(key)
  let found: string | undefined
  // Every key is compared, so that the time taken says nothing.
  for (const [id, { hash }] of Object.entries(keysMade(root))) {
    const kept = Buffer.from(hash, "hex")
    if (kept.length === given.length && timingSafeEqual(kept, given) && people && Object.hasOwn(people, id)) found = id
  }
  return found
}
