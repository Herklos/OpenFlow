// A failure of an outside call, with what the engine needs to know about it.
export class ConnectError extends Error {
  readonly code: string
  readonly retryable: boolean
  readonly retryAfterMs?: number
  constructor(code: string, message: string, retryable = true, retryAfterMs?: number) {
    super(message)
    this.name = "ConnectError"
    this.code = code
    this.retryable = retryable
    this.retryAfterMs = retryAfterMs
  }
}
