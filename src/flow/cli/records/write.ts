// A change from a command: applied here when nothing holds the project's lock, else handed to whoever does.
import { rmSync } from "node:fs"
import { join } from "node:path"
import { acquireLock, LockHeld, type Lock } from "../../../lock.ts"
import { gestureResult, inboxDir, MAX_BYTES, sendGesture } from "../../host/inbox.ts"
import { applyKind, type KindGesture } from "../../records/change-kind.ts"
import { applyRecord, type RecordGesture } from "../../records/gesture.ts"
import { applyForget } from "../../privacy/forget.ts"
import { applyMerge } from "../../records/merge/apply.ts"
import { applyImport, type ImportGesture } from "../../records/transfer/apply.ts"
import { loadConfig } from "../../def/index.ts"
import { Engine, type Applied } from "../../run/index.ts"
import type { Gesture } from "../../types.ts"

type ForgetGesture = Extract<Gesture, { type: "forget" }>
type MergeGesture = Extract<Gesture, { type: "merge" }>

const WAIT_MS = 15_000
const IMPORT_WAIT_MS = 120_000

function tryLock(root: string): Lock | undefined {
  try { return acquireLock(join(root, ".flows")) } catch (error) {
    if (!(error instanceof LockHeld)) throw error
  }
}

/**
 * Undefined when the holder did not answer: the change stays in the inbox for the next host.
 * The holder may be another command, which reads no inbox: then the change is taken back and applied here.
 */
export async function writeRecord(root: string, gesture: RecordGesture | ImportGesture | ForgetGesture | KindGesture | MergeGesture, waitMs = gesture.type === "record" || gesture.type === "kind" ? WAIT_MS : IMPORT_WAIT_MS): Promise<Applied | undefined> {
  const end = Date.now() + waitMs
  let sent: string | undefined
  for (;;) {
    const lock = tryLock(root)
    if (lock) {
      try {
        if (sent !== undefined) {
          const answered = await gestureResult(root, sent, 0)
          if (answered) return answered
          rmSync(join(inboxDir(root), `${sent}.json`), { force: true })
        }
        if (gesture.type === "forget") {
          if (!gesture.cancel) return applyForget(root, gesture.id, new Date(), { plan: gesture.plan, cases: gesture.cases, linked: gesture.linked })
          // Cancelling is the engine's: one with no providers ends the runs and starts nothing.
          const engine = new Engine({ root, config: () => loadConfig(root).config, providers: new Map() })
          try { return await engine.apply(gesture) } finally { await engine.close() }
        }
        if (gesture.type === "merge") return applyMerge(root, gesture.keep, gesture.gone, new Date(), gesture.plan)
        if (gesture.type === "kind") return applyKind(root, gesture, new Date())
        // A holder that died may have applied what is taken back here.
        const id = sent
        return gesture.type === "import" ? applyImport(root, gesture, new Date(), gesture.by, id) : applyRecord(root, gesture, new Date(), gesture.by, id)
      } finally {
        lock.release()
      }
    }
    if (sent === undefined && gesture.type === "import" && Buffer.byteLength(JSON.stringify(gesture)) > MAX_BYTES - 1024) {
      return { ok: false, error: "too_large", message: "the running host takes at most 4 MB at once: import the file in parts, or stop the host first" }
    }
    sent ??= sendGesture(root, gesture).id
    const answered = await gestureResult(root, sent, 100)
    if (answered || Date.now() >= end) return answered
  }
}
