// Sends the digest of each `notify` entry at its time. .flows/state/digest.json keeps what each has covered.
import { createHash } from "node:crypto"
import { deliver } from "../host/send.ts"
import { stateFile } from "../host/state.ts"
import type { FlowsConfig, Notify } from "../types.ts"
import { buildDigest } from "./digest.ts"
import { isQuiet, lastStrike } from "./quiet.ts"

const TRIES = 3

/** `since`: covered up to here. `handled`: the last strike of `at` that is done with. */
type Seen = { since: string; handled: string; tries?: number }
type State = { targets: Record<string, Seen> }

export const digestKey = (target: Notify) => createHash("sha256").update(JSON.stringify(target)).digest("hex").slice(0, 12)

export type DigestOptions = { root: string; config: () => FlowsConfig; log: (line: string) => void; now: () => Date; retryMs?: number }

export function createDigests(options: DigestOptions) {
  const { root, log, now } = options
  const state = stateFile<State>(root, "digest.json", { targets: {} })
  const flying = new Map<string, Promise<void>>()
  const retryAt = new Map<string, number>()

  async function send(key: string, target: Notify, strike: string) {
    const seen = state.data.targets[key]!
    const at = now()
    const digest = buildDigest(root, seen.since, at, target.flows)
    const problem = digest && (await deliver(root, target, digest))
    if (problem === undefined) {
      state.data.targets[key] = { since: at.toISOString(), handled: strike }
    } else {
      seen.tries = (seen.tries ?? 0) + 1
      log(`digest: try ${seen.tries} of ${TRIES} failed: ${problem}`)
      // Given up: the next digest covers this one too.
      if (seen.tries >= TRIES) state.data.targets[key] = { since: seen.since, handled: strike }
      else retryAt.set(key, Date.now() + (options.retryMs ?? 2000) * seen.tries)
    }
    state.save()
  }

  return {
    tick() {
      const config = options.config()
      for (const target of config.notify ?? []) {
        if (!target.on.includes("digest") || !target.at) continue
        const key = digestKey(target)
        const at = now()
        const strike = lastStrike(target.at, at).toISOString()
        const seen = state.data.targets[key]
        // Seen for the first time: the first digest is the next time `at` comes.
        if (!seen) {
          state.data.targets[key] = { since: at.toISOString(), handled: strike }
          state.save()
          continue
        }
        if (seen.handled >= strike || isQuiet(config.quiet, at) || flying.has(key) || (retryAt.get(key) ?? 0) > Date.now()) continue
        if ("url" in target && target.secret_env && !process.env[target.secret_env]) continue
        flying.set(key, send(key, target, strike).catch((e) => log(`digest: ${(e as Error).message}`)).finally(() => flying.delete(key)))
      }
    },
    async flush() {
      await Promise.all(flying.values())
    },
  }
}
