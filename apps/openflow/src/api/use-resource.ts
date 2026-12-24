import { useEffect, useState } from "react"
import { ApiError, type Client } from "./client.ts"

export type Resource<T> = { data?: T; error?: ApiError; loading: boolean }

/** Fetches `path`, again whenever `revision` moves. The last data stays on screen while it refreshes. */
export function useResource<T>(client: Client, path: string | null, revision: string): Resource<T> {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: ApiError; done: boolean }>({ path: null, done: false })
  useEffect(() => {
    if (path === null) return
    const stop = new AbortController()
    client.get<T>(path, stop.signal).then(
      (data) => { if (!stop.signal.aborted) setState({ path, data, done: true }) },
      (error: ApiError) => { if (!stop.signal.aborted) setState((prev) => ({ path, data: prev.path === path ? prev.data : undefined, error, done: true })) },
    )
    return () => stop.abort()
  }, [client, path, revision])
  const same = state.path === path
  return { data: same ? state.data : undefined, error: same ? state.error : undefined, loading: path !== null && !(same && state.done) }
}
