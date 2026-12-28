import { useState } from "react"
import type { Gesture } from "../../../../src/flow/types.ts"
import type { GesturePayload } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "./client.ts"
import { useFlow } from "./live.tsx"

export type Asked = { gesture: Extract<Gesture, { type: "retry" }>; done: string; writes: ApiError["writes"] }

/** Sends an owner gesture and reports what happened in the notice bar. */
export function useGesture() {
  const flow = useFlow()
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  // A retry that would send something again waits here for a yes.
  const [asked, setAsked] = useState<Asked | null>(null)
  /** `place` shows a refusal at the field it is about, and says whether it could. */
  const send = async (gesture: Gesture, done: string, place?: (field: string, message: string) => boolean): Promise<GesturePayload | null> => {
    setBusy(gesture.type)
    setError("")
    try {
      const result = await flow.client.gesture(gesture)
      flow.say(result.queued ? "Queued. It applies when a host is running." : done)
      flow.refresh()
      return result
    } catch (problem) {
      const failed = problem as ApiError
      if (failed.code === "resends_writes" && gesture.type === "retry") {
        setAsked({ gesture, done, writes: failed.writes })
        return null
      }
      if (failed.field && place?.(failed.field, failed.message)) return null
      setError(failed.next ? `${failed.message} ${failed.next}` : failed.message)
      return null
    } finally {
      setBusy("")
    }
  }
  return { send, busy, error, asked, unask: () => setAsked(null) }
}
