import type { ErrorPayload, EvalGesture, GestureBody, GesturePayload } from "../../../../src/flow/web/contract.ts"
import type { Gesture, Problem } from "../../../../src/flow/types.ts"

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly problems: Problem[]
  readonly next?: string
  /** The field of the form that was refused, when it is about one. */
  readonly field?: string
  readonly writes: NonNullable<ErrorPayload["writes"]>
  constructor(status: number, body: Partial<ErrorPayload>) {
    super(body.message || (status ? `The server answered ${status}.` : "The server did not answer."))
    this.name = "ApiError"
    this.status = status
    this.code = body.error ?? (status ? "http_error" : "network")
    this.problems = body.problems ?? []
    this.next = body.next
    this.field = (body as { field?: string }).field
    this.writes = body.writes ?? []
  }
}

export type Fetcher = typeof fetch
export type Client = ReturnType<typeof createClient>

export function query(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") q.set(key, String(value))
  const text = q.toString()
  return text ? `?${text}` : ""
}

export function createClient(token: () => string, fetcher: Fetcher = (...args) => fetch(...args)) {
  const request = async <T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> => {
    const headers: Record<string, string> = {}
    const value = token()
    if (value) headers.authorization = `Bearer ${value}`
    if (init.body !== undefined) headers["content-type"] = "application/json"
    let res: Response
    try {
      res = await fetcher(`/api/flow${path}`, { method: init.method ?? "GET", headers, signal: init.signal, body: init.body === undefined ? undefined : JSON.stringify(init.body) })
    } catch {
      throw new ApiError(0, {})
    }
    const body = await res.json().catch(() => null) as unknown
    if (!res.ok) throw new ApiError(res.status, (body ?? {}) as Partial<ErrorPayload>)
    if (body === null) throw new ApiError(res.status, { message: "The server sent a reply that is not JSON." })
    return body as T
  }
  return {
    /** A file of a run. A link cannot send the token, so the bytes are fetched and handed over. */
    blob: async (path: string, signal?: AbortSignal): Promise<Blob> => {
      const value = token()
      let res: Response
      try {
        res = await fetcher(`/api/flow${path}`, { headers: value ? { authorization: `Bearer ${value}` } : {}, signal })
      } catch {
        throw new ApiError(0, {})
      }
      if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))) as Partial<ErrorPayload>)
      return res.blob()
    },
    get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
    put: <T>(path: string, body: unknown) => request<T>(path, { method: "PUT", body }),
    post: <T>(path: string, body: unknown) => request<T>(path, { method: "POST", body }),
    gesture: (gesture: Gesture | EvalGesture) => {
      const body: GestureBody = { gesture, click_id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}` }
      return request<GesturePayload>("/gesture", { method: "POST", body })
    },
  }
}
