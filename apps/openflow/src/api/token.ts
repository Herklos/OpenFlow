// The token arrives in the URL fragment (#t=...), is kept for this browser, and leaves the address bar.
export const TOKEN_KEY = "openflow-token"

export function takeHashToken(hash: string): { token: string; hash: string } {
  const params = new URLSearchParams(hash.replace(/^#/, ""))
  const token = params.get("t") ?? ""
  if (!token) return { token: "", hash }
  params.delete("t")
  const rest = params.toString()
  return { token, hash: rest ? `#${rest}` : "" }
}

export function readToken(): string {
  if (typeof window === "undefined") return ""
  const taken = takeHashToken(window.location.hash)
  if (taken.token) {
    try { window.localStorage.setItem(TOKEN_KEY, taken.token) } catch { /* private mode */ }
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}${taken.hash}`)
    memory = taken.token
  }
  if (memory) return memory
  try { memory = window.localStorage.getItem(TOKEN_KEY) ?? "" } catch { /* private mode */ }
  return memory
}

let memory = ""
