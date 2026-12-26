// Preload: the process dies as it is about to write a gesture's result, with the gesture already applied.
import fs from "node:fs"
import { syncBuiltinESMExports } from "node:module"

const rename = fs.renameSync
fs.renameSync = (from, to) => {
  if (String(to).includes("/inbox/results/")) process.kill(process.pid, "SIGKILL")
  return rename(from, to)
}
syncBuiltinESMExports()
