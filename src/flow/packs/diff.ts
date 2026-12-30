// The lines an update would change, by git: it is there wherever a pack is fetched, and says it in the way people know.
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { gitBin, gitEnv } from "../../root.ts"
import { current, type Changes } from "./plan.ts"

/** From the files of the project to those of the pack. A `.new` file is compared with the one it is put beside. */
export function diffOf(root: string, changes: Changes): string {
  const dir = mkdtempSync(join(tmpdir(), "openflow-diff-"))
  const put = (side: "yours" | "pack", path: string, data: Buffer | undefined) => {
    if (!data) return
    mkdirSync(dirname(join(dir, side, path)), { recursive: true })
    writeFileSync(join(dir, side, path), data)
  }
  try {
    for (const side of ["yours", "pack"]) mkdirSync(join(dir, side))
    for (const { path, data, how } of changes.writes) {
      const target = how === "new" ? path.slice(0, -".new".length) : path
      put("yours", target, current(root, target))
      put("pack", target, data)
    }
    for (const path of changes.deletes) put("yours", path, current(root, path))
    const run = spawnSync(gitBin(), ["diff", "--no-index", "--no-color", "--no-ext-diff", "--no-textconv", "--no-prefix", "--no-renames", "yours", "pack"], { cwd: dir, encoding: "utf8", env: gitEnv(), maxBuffer: 64 * 1024 * 1024 })
    if (run.status !== 0 && run.status !== 1) throw new Error(`git diff failed: ${(run.stderr || run.error?.message || "").trim().slice(0, 300)}`)
    return run.stdout
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
