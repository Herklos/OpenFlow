// Sends the `record` gesture and keeps the server's code, so a conflict can be told from other refusals.
import type { Gesture } from "../../../../src/flow/types.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"

export type Sent = { ok: true; record?: string; queued: boolean } | { ok: false; conflict: boolean; message: string; /** The field it is about, when it is about one. */ field?: string }

export function useRecordGesture() {
  const flow = useFlow()
  return async (gesture: Gesture, done: string): Promise<Sent> => {
    try {
      const result = await flow.client.gesture(gesture)
      flow.say(result.queued ? "Queued. It applies when a host is running." : done)
      flow.refresh()
      return { ok: true, record: (result.data as { id?: string } | undefined)?.id, queued: result.queued }
    } catch (problem) {
      const failed = problem as ApiError
      const conflict = failed.code === "conflict"
      if (conflict) flow.refresh()
      return { ok: false, conflict, message: failed.next ? `${failed.message} ${failed.next}` : failed.message, field: failed.field }
    }
  }
}
