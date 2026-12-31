// What a stop left for a person to know, for `needs`, `status` and the page.
import type { NeedsPayload } from "../web/contract.ts"
import { lastRestart } from "./alive.ts"
import { damagedRuns, lostStates } from "./broken.ts"

export function afterStop(root: string): Pick<NeedsPayload, "damaged" | "lost" | "restart"> {
  const restart = lastRestart(root)
  return { damaged: damagedRuns(root), lost: lostStates(root), ...(restart ? { restart } : {}) }
}
