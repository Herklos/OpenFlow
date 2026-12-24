import { useState } from "react"
import type { ConfigPayload, SaveConfigBody } from "../../../../../src/flow/web/contract.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useResource } from "../../api/use-resource.ts"
import { flowsKey } from "../../model/stream.ts"
import { useFresh } from "../use-fresh.ts"

/** The part of config.yaml the page may change. A save that comes too late loads the new file and says so. */
export function useConfig() {
  const flow = useFlow()
  const [round, setRound] = useState(0)
  const found = useResource<ConfigPayload>(flow.client, "/config", `${flowsKey(flow.live)}.${round}`)
  const [data, setData] = useFresh(found.data)
  const [busy, setBusy] = useState("")
  /** What was refused, and by which part of the page it was asked. */
  const [refused, setRefused] = useState({ part: "", message: "" })
  const save = async (part: string, change: Omit<SaveConfigBody, "base">, done: string): Promise<boolean> => {
    if (!data) return false
    setBusy(part)
    setRefused({ part: "", message: "" })
    try {
      setData(await flow.client.post<ConfigPayload>("/config", { base: data.base, ...change } satisfies SaveConfigBody))
      flow.say(done)
      return true
    } catch (problem) {
      const failed = problem as ApiError
      const late = failed.code === "config_changed"
      if (late) setRound((n) => n + 1)
      setRefused({ part, message: late ? "The settings changed in the meantime. The new ones are loaded: check them, then save again." : failed.message })
      return false
    } finally {
      setBusy("")
    }
  }
  return { data, error: found.error, save, busy, errorOf: (part: string) => (refused.part === part ? refused.message : ""), clear: () => setRefused({ part: "", message: "" }), blocked: flow.blocked }
}
export type Config = ReturnType<typeof useConfig>
