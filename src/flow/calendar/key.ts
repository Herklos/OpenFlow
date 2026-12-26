// The key of the calendar address. Only its hash is kept: it is shown once, when it is made.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const file = (root: string) => join(root, ".flows", "state", "calendar.json")
const digest = (text: string) => createHash("sha256").update(text).digest()

export function keyMade(root: string): string | undefined {
  try { return (JSON.parse(readFileSync(file(root), "utf8")) as { made: string }).made } catch { return undefined }
}

export function makeKey(root: string, now = new Date()): string {
  const key = randomBytes(24).toString("base64url")
  mkdirSync(join(root, ".flows", "state"), { recursive: true })
  const temp = `${file(root)}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify({ hash: digest(key).toString("hex"), made: now.toISOString() }), { mode: 0o600 })
  renameSync(temp, file(root))
  return key
}

export const dropKey = (root: string) => rmSync(file(root), { force: true })

/** False while no key was made. The time it takes says nothing about how much of the key is right. */
export function keyFits(root: string, given: string): boolean {
  let hash: Buffer
  try { hash = Buffer.from((JSON.parse(readFileSync(file(root), "utf8")) as { hash: string }).hash, "hex") } catch { return false }
  return hash.length === 32 && timingSafeEqual(digest(given), hash)
}
