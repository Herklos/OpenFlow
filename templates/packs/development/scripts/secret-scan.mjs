// Looks for keys left in the files git tracks, in the current directory. No model, no network.
// $IGNORE: paths to leave out, one on each line, such as "test/fixtures" or "*.example".
// stdout: {files, cut, findings: [{key, what, where}]}, at most 2,000 of them; `cut` says that there are more. What was found is never printed, only where it is.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { lstatSync, readFileSync } from "node:fs"

const KINDS = [
  ["a private key", /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----\s*(?:\\n)?\s*(?:(?:Proc-Type|DEK-Info):[^\n]*\s+)*[A-Za-z0-9+/=]{40}[A-Za-z0-9+/=\s\\]*/],
  ["an AWS key", /\bAKIA[0-9A-Z]{16}\b/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,})\b/],
  ["a GitLab token", /\bglpat-[A-Za-z0-9_-]{20,}/],
  ["a Slack token", /\bxox[abprs]-[0-9]+-[A-Za-z0-9-]{20,}/],
  ["a Stripe key", /\b[rs]k_live_[A-Za-z0-9]{20,}/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["a model provider's key", /\bsk-(?:ant-|proj-)[A-Za-z0-9_-]{32,}/],
]
const ignore = (process.env.IGNORE ?? "").split("\n").map((line) => line.trim()).filter(Boolean).map((path) => `:(exclude)${path}`)
const paths = execFileSync("git", ["ls-files", "-z", "--", ".", ...ignore], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).split("\0").filter(Boolean)
const findings = []
let files = 0
for (const path of paths) {
  let text
  try {
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024) continue
    const bytes = readFileSync(path)
    if (bytes.subarray(0, 8000).includes(0)) continue
    text = bytes.toString("utf8")
  } catch { continue } // Deleted in the checkout and still in git's list.
  files++
  for (const [what, pattern] of KINDS) {
    for (const match of text.matchAll(new RegExp(pattern, "g"))) {
      const line = text.slice(0, match.index).split("\n").length
      // The key tells findings apart from week to week, also when lines are added above. It does not give the secret away.
      const key = `secret ${path} ${createHash("sha256").update(match[0]).digest("hex").slice(0, 12)}`
      if (findings.some((one) => one.key === key)) continue // Twice in one file.
      findings.push({ key, what: `It looks like ${what} is in a file git tracks. If it is real, revoke it where it was made: taking it out of the file leaves it in the history`, where: `${path}:${line}` })
    }
  }
}
console.log(JSON.stringify({ files, cut: findings.length > 2000, findings: findings.slice(0, 2000) }))
