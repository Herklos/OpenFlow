import { useState } from "react"
import type { Gesture } from "../../../../src/flow/types.ts"
import type { GesturePayload } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "./client.ts"
import { useFlow } from "./live.tsx"

/** Sends an owner gesture and reports what happened in the notice bar. */
export function useGesture() {
  const flow = useFlow()
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const send = async (gesture: Gesture, done: string): Promise<GesturePayload | null> => {
    setBusy(gesture.type)
    setError("")
    try {
      const result = await flow.client.gesture(gesture)
      flow.say(result.queued ? "Queued. It applies when a host is running." : done)
      flow.refresh()
      return result
    } catch (problem) {
      const failed = problem as ApiError
      setError(failed.next ? `${failed.message} ${failed.next}` : failed.message)
      return null
    } finally {
      setBusy("")
    }
  }
  return { send, busy, error }
}
