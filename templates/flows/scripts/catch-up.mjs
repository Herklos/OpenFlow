// Brings what the base branch got meanwhile ($MOVED, a commit) into the branch of the work, in its worktree.
// Prints {commit, conflicts, unreviewed, round}. Only the reviewed commit ($COMMIT), or the one made here before that then passed
// the check ($CAUGHT_UP), goes on: when the branch holds something else, `unreviewed` is true and nothing is merged. With conflicts the merge is left open, with git's marks in the files, and `commit`
// is the work as it was: the builder resolves them, and commit.sh ends the merge. $ROUND comes back as `round`, so that
// a later step can tell whether this is news.
import { execFileSync, spawnSync } from "node:child_process"

const git = (...args) => execFileSync("git", ["-c", "core.quotePath=false", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim()
const stop = (why) => { console.error(why); process.exit(1) }
const { MOVED = "", BASE = "", COMMIT = "", CAUGHT_UP = "", ROUND = "0" } = process.env
if (!/^[0-9a-f]{40,64}$/.test(MOVED)) stop(`"${MOVED}" is not a commit to bring in`)

const open = () => spawnSync("git", ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]).status === 0
const unmerged = () => git("diff", "--name-only", "--diff-filter=U", "-z").split("\0").filter(Boolean)
const say = (unreviewed) => { console.log(JSON.stringify({ commit: git("rev-parse", "HEAD"), conflicts: unmerged(), unreviewed, round: Number(ROUND) })); process.exit(0) }
const known = [COMMIT, CAUGHT_UP].filter(Boolean)
const [head, first, second] = git("rev-list", "--parents", "-n", "1", "HEAD").split(" ")
// The second is what this script made before it was cut off.
if (!known.includes(head) && !(known.includes(first) && second === MOVED)) say(true)
// A merge that is open already was left by an attempt that was cut off, or by a builder that gave up. When nothing in it
// conflicts any more, somebody solved it and nobody reviewed how.
if (!open()) {
  // The work is committed. What lies beside it was written by the check, or by somebody since: it is put aside, not lost.
  if (git("status", "--porcelain")) {
    git("stash", "push", "--quiet", "--include-untracked", "-m", `Left in the worktree of ${git("rev-parse", "--short", "HEAD")}`)
    console.error("files that were not committed are in git stash now")
  }
  const merge = spawnSync("git", ["-c", "rerere.enabled=false", "merge", "--no-ff", "--no-edit", "-m", `Merge ${BASE || "the base branch"} into the work`, MOVED], { encoding: "utf8" })
  if (merge.status !== 0 && !unmerged().length) stop(`git could not merge: ${merge.stdout}${merge.stderr}`)
} else if (!unmerged().length) say(true)
say(false)
