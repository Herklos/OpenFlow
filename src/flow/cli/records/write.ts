// A change from a command: applied here when nothing holds the project's lock, else handed to whoever does.
import { rmSync } from "node:fs"
import { join } from "node:path"
import { acquireLock, LockHeld, type Lock } from "../../../lock.ts"
import { gestureResult, inboxDir, sendGesture } from "../../host/inbox.ts"
import { applyRecord, type RecordGesture } from "../../records/gesture.ts"
import { applyImport, type ImportGesture } from "../../records/transfer/apply.ts"
import type { Applied } from "../../run/index.ts"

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
export async function writeRecord(root: string, gesture: RecordGesture | ImportGesture, waitMs = gesture.type === "import" ? IMPORT_WAIT_MS : WAIT_MS): Promise<Applied | undefined> {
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
        return gesture.type === "import" ? applyImport(root, gesture, new Date()) : applyRecord(root, gesture, new Date())
      } finally {
        lock.release()
      }
    }
    sent ??= sendGesture(root, gesture).id
    const answered = await gestureResult(root, sent, 100)
    if (answered || Date.now() >= end) return answered
  }
}
