// Where the paired phones are kept, and what else would let a program take the place of a phone.
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const phoneDir = (root: string) => join(root, ".flows", "state", "phone")
export const PHONE_FILES = "*.flows/state/phone/*"

/** What commands Tailscale: who reaches it can point our address at a page of their own. */
const network = () => ["/run/tailscale", "/var/run/tailscaled.socket", "/Library/Tailscale", "/Applications/Tailscale.app", join(homedir(), "Library/Group Containers/io.tailscale.ipn.macos")]

/** Shut to agents, scripts and converters. The folder is made first: a sandbox can only hide what is there when it starts. */
export function phonePaths(root: string): string[] {
  const dir = phoneDir(root)
  if (existsSync(join(root, ".flows"))) {
    try { mkdirSync(dir, { recursive: true, mode: 0o700 }) } catch { /* a project that cannot be written has no phones */ }
  }
  let text = ""
  try { text = readFileSync(join(dir, "phones.json"), "utf8") } catch { return [dir] }
  return /"on": false/.test(text) ? [dir] : [dir, ...network()]
}
