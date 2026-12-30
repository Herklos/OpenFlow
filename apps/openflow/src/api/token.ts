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

export const hadToken = () => readToken() !== ""

export function keepToken(token: string) {
  memory = token
  try { if (token) window.localStorage.setItem(TOKEN_KEY, token); else window.localStorage.removeItem(TOKEN_KEY) } catch { /* private mode */ }
}

/** The key in what a person pasted: the key alone, or the address it came in. Empty when there is none. */
export function keyIn(text: string): string {
  const pasted = text.trim()
  const key = pasted.includes("#") ? takeHashToken(pasted.slice(pasted.indexOf("#"))).token : pasted.replace(/^OPENFLOW_KEY=/, "")
  return /^[\w-]+$/.test(key) ? key : ""
}

/** The next person at this computer answers in their own name. The other tabs of this browser sign out as well. */
export function signOut() {
  keepToken("")
  window.location.assign("/")
}

/** Another tab signed out, or somebody else signed in there: this one must not go on in the old name. */
export function onOtherTab(event: { key: string | null; newValue: string | null }) {
  if (event.key === TOKEN_KEY && (event.newValue ?? "") !== memory) window.location.reload()
}

let memory = ""
