// The paired phones, under .flows/state/phone/: agents and scripts can neither read nor change it. It holds hashes and public keys, and the key that signs notifications.
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto"
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { acquireLock, LockHeld } from "../../lock.ts"
import { phoneDir } from "./place.ts"
import { generatePairCode, normalizePairCode } from "../../web/remote/pairing.ts"

export type Passkey = { id: string; /** SubjectPublicKeyInfo, base64url. */ key: string; alg: -7 | -257; count: number }
export type Subscription = { endpoint: string }
export type Phone = {
  id: string; name: string; status: "pending" | "active"
  /** SHA-256 of the key the phone holds. */
  token_hash: string
  passkey: Passkey
  created_at: string; seen_at: string
  /** Shown on both sides while the desk confirms. */
  number?: string
  push?: Subscription
}
export type PhoneState = {
  on: boolean
  /** Host and port of the private address, as a browser sends them. */
  host?: string
  /** The login the private network must name in every request. */
  login?: string
  /** The port the door has, or had last: another one each time, so that no program waits on it. */
  port?: number
  /** Ports the address may still lead to, should a program of ours have died. */
  ports?: number[]
  /** The process whose door is open and answers at the address. */
  open?: number
  code?: { digest: string; salt: string; expires: number; failures: number }
  phones: Phone[]
  vapid?: { public: string; private: string }
  /** Questions a notification went out for. */
  told?: string[]
}

export const CODE_MS = 120_000
export const CODE_TRIES = 5
export const UNUSED_MS = 30 * 24 * 60 * 60 * 1000
const SEEN_EVERY_MS = 60_000

const fileOf = (root: string) => join(phoneDir(root), "phones.json")

const hash = (text: string) => createHash("sha256").update(text, "utf8").digest("hex")
/** Slow on purpose: a code is short, and lives two minutes. */
const slow = (code: string, salt: string) => scryptSync(code, salt, 32).toString("hex")
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** Throws on a damaged file, so that nobody is let in by an empty one and no list is written over. */
export function readPhones(root: string): PhoneState {
  let text: string
  try { text = readFileSync(fileOf(root), "utf8") } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { on: false, phones: [] }
    throw e
  }
  const state = JSON.parse(text) as PhoneState
  if (!state || typeof state !== "object" || !Array.isArray(state.phones)) throw new Error(`${fileOf(root)} is damaged: remove it and pair again`)
  return state
}

const pause = new Int32Array(new SharedArrayBuffer(4))

/** One change at a time, by the door and by the command. */
export function changePhones<T>(root: string, change: (state: PhoneState) => T): T {
  const dir = phoneDir(root)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  let lock: ReturnType<typeof acquireLock> | undefined
  for (const end = Date.now() + 2000; !lock; ) {
    try { lock = acquireLock(dir) } catch (e) {
      if (!(e instanceof LockHeld) || Date.now() > end) throw e
      Atomics.wait(pause, 0, 0, 10)
    }
  }
  try {
    const state = readPhones(root)
    const result = change(state)
    const temp = `${fileOf(root)}.${process.pid}.tmp`
    writeFileSync(temp, JSON.stringify(state, null, 2), { mode: 0o600 })
    renameSync(temp, fileOf(root))
    return result
  } finally { lock.release() }
}

const expired = (phone: Phone, now: number) => {
  const seen = Date.parse(phone.seen_at)
  return !Number.isFinite(seen) || now - seen >= (phone.status === "pending" ? CODE_MS : UNUSED_MS)
}
/** Those that may still be used. */
export const livePhones = (state: PhoneState, now = Date.now()) => state.phones.filter((phone) => !expired(phone, now))

/** Kept before the address leads there. */
export const usePort = (root: string, port: number) =>
  changePhones(root, (state) => { Object.assign(state, { port, ports: [...(state.ports ?? []).slice(-19), port] }) })

export function newCode(root: string, now = Date.now()): string {
  const code = generatePairCode()
  const salt = randomBytes(16).toString("hex")
  const digest = slow(code.replace("-", ""), salt)
  changePhones(root, (state) => { state.code = { digest, salt, expires: now + CODE_MS, failures: 0 } })
  return code
}

/** Uses the code up. A wrong one counts, and the fifth ends it. */
export function takeCode(root: string, given: unknown, now = Date.now()): boolean {
  if (!readPhones(root).code) return false
  return changePhones(root, (state) => {
    if (!state.code || now >= state.code.expires) { delete state.code; return false }
    const code = normalizePairCode(given)
    if (code && same(slow(code, state.code.salt), state.code.digest)) { delete state.code; return true }
    if (++state.code.failures >= CODE_TRIES) delete state.code
    return false
  })
}

/** The phone waits for a yes at the desk. Answers with the key only it will hold. */
export function addPhone(root: string, name: string, passkey: Passkey, now = Date.now()): { token: string; phone: Phone } {
  const token = randomBytes(32).toString("base64url")
  const at = new Date(now).toISOString()
  const phone: Phone = { id: randomBytes(4).toString("hex"), name, status: "pending", token_hash: hash(token), passkey, created_at: at, seen_at: at, number: String(randomInt(1000, 10_000)) }
  changePhones(root, (state) => { state.phones = [...livePhones(state, now), phone] })
  return { token, phone }
}

export function confirmPhone(root: string, id: string, now = Date.now()): boolean {
  return changePhones(root, (state) => {
    const phone = livePhones(state, now).find((p) => p.id === id && p.status === "pending")
    if (!phone) return false
    phone.status = "active"
    phone.seen_at = new Date(now).toISOString()
    delete phone.number
    return true
  })
}

export function removePhone(root: string, id: string): Phone | undefined {
  return changePhones(root, (state) => {
    const phone = state.phones.find((p) => p.id === id)
    state.phones = state.phones.filter((p) => p !== phone)
    return phone
  })
}

/** Read from the file at every request, so a phone removed at the desk is out at once. */
export function phoneOf(root: string, token: string, now = Date.now()): Phone | undefined {
  const state = readPhones(root)
  const given = hash(token)
  const phone = state.on ? livePhones(state, now).find((p) => same(p.token_hash, given)) : undefined
  if (phone?.status === "active" && now - Date.parse(phone.seen_at) >= SEEN_EVERY_MS) {
    changePhones(root, (fresh) => { const p = fresh.phones.find((one) => one.id === phone.id); if (p) p.seen_at = new Date(now).toISOString() })
  }
  return phone
}
