// "OpenFlow needs you": a notification with no content, sent through the push service of the phone's browser.
import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto"
import { questions } from "./questions.ts"
import { changePhones, livePhones, readPhones, type PhoneState } from "./store.ts"

/** The phone names the address, so only the services of browsers are called. */
const SERVICES = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/]
const RETRY_MS = 60_000

export function pushAddress(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return
  let url: URL
  try { url = new URL(value) } catch { return }
  if (url.protocol !== "https:" || url.port || url.username || url.password || !SERVICES.some((name) => name.test(url.hostname))) return
  return url.href
}

export function pushKey(root: string): string {
  const had = readPhones(root).vapid
  if (had) return had.public
  return changePhones(root, (state) => {
    if (!state.vapid) {
      const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
      const { x, y } = publicKey.export({ format: "jwk" }) as { x: string; y: string }
      state.vapid = {
        public: Buffer.concat([Buffer.from([4]), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]).toString("base64url"),
        private: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url"),
      }
    }
    return state.vapid.public
  })
}

function authorization(vapid: NonNullable<PhoneState["vapid"]>, endpoint: string, now: number): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const text = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: "https://github.com/Herklos/OpenFlow" })}`
  const key = createPrivateKey({ key: Buffer.from(vapid.private, "base64url"), format: "der", type: "pkcs8" })
  return `vapid t=${text}.${sign("sha256", Buffer.from(text), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}, k=${vapid.public}`
}

export type Teller = { tick(): Promise<void> }

/** Tells each phone once of a question it can answer. */
export function createTeller({ root, log, quiet = () => false, send = fetch, now = Date.now }: { root: string; log: (line: string) => void; quiet?: () => boolean; send?: typeof fetch; now?: () => number }): Teller {
  let busy = false
  let after = 0
  return {
    async tick() {
      if (busy || now() < after || quiet()) return
      const state = readPhones(root)
      const phones = livePhones(state, now()).filter((p) => p.status === "active" && p.push)
      if (!state.on || !state.vapid || !phones.length) return
      const told = state.told ?? []
      const waiting = questions(root).filter((q) => !q.desk).map((q) => `${q.run}/${q.node}/${q.index ?? ""}/${q.since}`)
      const fresh = waiting.some((key) => !told.includes(key))
      if (!fresh && told.length === waiting.length) return
      busy = true
      try {
        const gone: string[] = []
        let failed = false
        if (fresh) await Promise.all(phones.map(async (phone) => {
          const { endpoint } = phone.push!
          try {
            const answer = await send(endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000), headers: { authorization: authorization(state.vapid!, endpoint, now()), ttl: "86400", urgency: "high", topic: "needs", "content-length": "0" } })
            if (answer.status === 404 || answer.status === 410) gone.push(phone.id)
            else if (!answer.ok) throw new Error(`the push service said ${answer.status}`)
          } catch (e) {
            failed = true
            log(`phone: ${phone.name} was not told: ${(e as Error).message}`)
          }
        }))
        if (failed) after = now() + RETRY_MS
        changePhones(root, (one) => {
          if (!failed) one.told = waiting
          for (const phone of one.phones) if (gone.includes(phone.id)) delete phone.push
        })
      } finally { busy = false }
    },
  }
}
