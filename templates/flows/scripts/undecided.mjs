// The files of an open merge that both sides changed and that are still exactly as one side left them, one on each line.
// A picture, a link or a file that one side deleted has no marks of a conflict, so nothing else shows that nobody looked.
// `git add` or `git rm` says that it was meant. For commit.sh.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { lstatSync, readFileSync, readlinkSync } from "node:fs"

const listed = spawnSync("git", ["ls-files", "--unmerged", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
if (listed.status !== 0) { console.error(listed.stderr); process.exit(1) }
/** As git names what is there; a folder is another repository, which only a person or `git add` can decide on. */
const now = (path, id) => {
  let stat
  try { stat = lstatSync(path) } catch { return "" } // Deleted: somebody decided.
  if (stat.isDirectory()) return id
  if (!stat.isSymbolicLink()) return spawnSync("git", ["hash-object", "--", path], { encoding: "utf8" }).stdout.trim()
  const to = readlinkSync(path, "buffer")
  return createHash(id.length === 64 ? "sha256" : "sha1").update(`blob ${to.length}\0`).update(to).digest("hex")
}
const paths = new Set()
for (const line of listed.stdout.split("\0").filter(Boolean)) {
  const [, id, stage, path] = /^\d+ ([0-9a-f]+) (\d)\t([\s\S]+)$/.exec(line)
  if (stage !== "1" && now(path, id) === id) paths.add(path)
}
for (const path of paths) console.log(path)
