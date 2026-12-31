// The old changes that a new rule is tried on: $FAULTY are changes in which the fault was seen, $GOOD those that were
// accepted, one on each line: a commit, or <commit>..<commit> for all that lies between. stdout: {cases: [{commit, faulty, diff}]}, at most 3 of each, with what each commit
// changed. A commit that git no longer has is left out, and so is one that was both.
import { spawnSync } from "node:child_process"

const lines = (text) => [...new Set((text ?? "").split("\n").map((line) => line.trim()).filter((line) => /^[0-9a-f]{7,64}(\.\.[0-9a-f]{7,64})?$/.test(line)))]
const LONGEST = 60_000
const faulty = lines(process.env.FAULTY)
const cases = []
for (const [list, wrong] of [[faulty, true], [lines(process.env.GOOD).filter((commit) => !faulty.includes(commit)), false]]) {
  let taken = 0
  for (const commit of list) {
    if (taken === 3) break
    // Against its first parent, so that a merge shows what it brought in.
    const how = commit.includes("..") ? ["diff"] : ["show", "-m", "--first-parent", "--format="]
    const shown = spawnSync("git", [...how, "--stat", "--patch", "--no-color", "--no-ext-diff", commit, "--", ":/", ":(top,exclude).flows"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
    if (shown.status !== 0 || !shown.stdout.trim()) continue
    taken++
    cases.push({ commit, faulty: wrong, diff: shown.stdout.length > LONGEST ? `${shown.stdout.slice(0, LONGEST)}\n[cut here]` : shown.stdout })
  }
}
console.log(JSON.stringify({ cases }))
