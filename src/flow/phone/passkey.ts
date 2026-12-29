// The part of WebAuthn this door needs: a new passkey, and a signature that says a person was there. No attestation is asked for.
import { createHash, createPublicKey, verify, type JsonWebKey } from "node:crypto"
import type { Passkey } from "./store.ts"

export type Expected = { challenge: string; origin: string; rpId: string }

export class PasskeyError extends Error {}
const refuse = (why: string): never => { throw new PasskeyError(why) }

const bytes = (value: unknown, name: string, max: number): Buffer => {
  if (typeof value !== "string" || !value || value.length > max || !/^[A-Za-z0-9_-]+$/.test(value)) refuse(`${name} is missing or not valid`)
  return Buffer.from(value as string, "base64url")
}

type Cbor = number | string | Buffer | boolean | null | Cbor[] | Map<Cbor, Cbor>

/** Definite lengths only, as authenticators write. Answers with the value and where it ends. */
function decode(data: Buffer, at = 0, depth = 0): [Cbor, number] {
  if (depth > 8 || at >= data.length) refuse("the passkey cannot be read")
  const major = data[at]! >> 5
  const small = data[at]! & 31
  at++
  if (major === 7) {
    if (small === 20 || small === 21) return [small === 21, at]
    if (small === 22) return [null, at]
    refuse("the passkey cannot be read")
  }
  let size = small
  if (small > 23) {
    const width = small === 24 ? 1 : small === 25 ? 2 : small === 26 ? 4 : 0
    if (!width || at + width > data.length) refuse("the passkey cannot be read")
    size = data.readUIntBE(at, width)
    at += width
  }
  if (major === 0) return [size, at]
  if (major === 1) return [-1 - size, at]
  if (size > data.length) refuse("the passkey cannot be read")
  if (major === 2 || major === 3) {
    if (at + size > data.length) refuse("the passkey cannot be read")
    const part = data.subarray(at, at + size)
    return [major === 2 ? part : part.toString("utf8"), at + size]
  }
  if (major === 4) {
    const list: Cbor[] = []
    for (let i = 0; i < size; i++) { const [value, next] = decode(data, at, depth + 1); list.push(value); at = next }
    return [list, at]
  }
  if (major !== 5) refuse("the passkey cannot be read")
  const map = new Map<Cbor, Cbor>()
  for (let i = 0; i < size; i++) {
    const [key, mid] = decode(data, at, depth + 1)
    const [value, next] = decode(data, mid, depth + 1)
    map.set(key, value)
    at = next
  }
  return [map, at]
}

function checkClient(raw: Buffer, type: string, expected: Expected): void {
  let client: { type?: unknown; challenge?: unknown; origin?: unknown; crossOrigin?: unknown } = {}
  try { client = JSON.parse(raw.toString("utf8")) } catch { refuse("the browser's part cannot be read") }
  if (client?.type !== type) refuse("this is another kind of signature")
  if (client.challenge !== expected.challenge) refuse("this signature is for something else")
  if (client.origin !== expected.origin || client.crossOrigin === true) refuse("this signature is from another page")
}

const PRESENT = 1, VERIFIED = 4, HAS_KEY = 64

/** Answers with the counter. */
function checkAuthenticator(data: Buffer, expected: Expected): number {
  if (data.length < 37) refuse("the signature is too short")
  if (!data.subarray(0, 32).equals(createHash("sha256").update(expected.rpId).digest())) refuse("this passkey is for another address")
  if (!(data[32]! & PRESENT) || !(data[32]! & VERIFIED)) refuse("the phone did not check that it is you")
  return data.readUInt32BE(33)
}

function keyOf(cose: Cbor): Pick<Passkey, "key" | "alg"> {
  if (!(cose instanceof Map)) return refuse("the passkey has no key")
  const part = (n: number, size?: number) => {
    const value = cose.get(n)
    if (!Buffer.isBuffer(value) || (size && value.length !== size)) return refuse("the key of the passkey is not valid")
    return value.toString("base64url")
  }
  let jwk: JsonWebKey | undefined
  const alg = cose.get(3)
  if (alg === -7 && cose.get(1) === 2 && cose.get(-1) === 1) jwk = { kty: "EC", crv: "P-256", x: part(-2, 32), y: part(-3, 32) }
  if (alg === -257 && cose.get(1) === 3) jwk = { kty: "RSA", n: part(-1), e: part(-2) }
  if (!jwk) return refuse("this kind of passkey is not supported")
  const key = createPublicKey({ key: jwk, format: "jwk" })
  if (alg === -257 && (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) refuse("the key of the passkey is too short")
  return { key: key.export({ type: "spki", format: "der" }).toString("base64url"), alg: alg as -7 | -257 }
}

/** `response` holds clientDataJSON and attestationObject, base64url. */
export function newPasskey(response: Record<string, unknown>, expected: Expected): Passkey {
  checkClient(bytes(response.clientDataJSON, "clientDataJSON", 8192), "webauthn.create", expected)
  const [object] = decode(bytes(response.attestationObject, "attestationObject", 32_768))
  const data = object instanceof Map ? object.get("authData") : undefined
  if (!Buffer.isBuffer(data)) return refuse("the passkey cannot be read")
  const count = checkAuthenticator(data, expected)
  if (!(data[32]! & HAS_KEY) || data.length < 55) refuse("the passkey has no key")
  const size = data.readUInt16BE(53)
  if (!size || size > 1023 || data.length < 55 + size) refuse("the passkey has no name")
  const [cose] = decode(data, 55 + size)
  return { id: data.subarray(55, 55 + size).toString("base64url"), count, ...keyOf(cose) }
}

/** Throws unless this passkey signed this challenge with a person checked. Answers with the new counter. */
export function checkPasskey(passkey: Passkey, response: Record<string, unknown>, expected: Expected): number {
  if (response.id !== passkey.id) refuse("this is not the passkey of this phone")
  const client = bytes(response.clientDataJSON, "clientDataJSON", 8192)
  const data = bytes(response.authenticatorData, "authenticatorData", 8192)
  checkClient(client, "webauthn.get", expected)
  const count = checkAuthenticator(data, expected)
  const signed = Buffer.concat([data, createHash("sha256").update(client).digest()])
  const key = createPublicKey({ key: Buffer.from(passkey.key, "base64url"), format: "der", type: "spki" })
  if (!verify("sha256", signed, key, bytes(response.signature, "signature", 4096))) refuse("the signature is not valid")
  // Passkeys that are synced always say 0.
  if ((count || passkey.count) && count <= passkey.count) refuse("this passkey may have been copied: pair the phone again")
  return count
}
