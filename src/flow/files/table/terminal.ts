// A `table` field in the terminal: a CSV file given with --field, or edited in $EDITOR.
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { tableFromCsv, tableOf, tableToCsv } from "./field.ts"
import type { InputSpec, Json } from "../../types.ts"
import { CliError } from "../../cli/common.ts"

/** `name=@file.csv`, `name=<CSV text>` or a JSON list. */
export function tableArgument(name: string, spec: InputSpec, text: string, cwd: string): Json {
  try {
    if (!text.startsWith("@")) return tableOf(spec, text)
    return tableFromCsv(spec.columns!, readFileSync(resolve(cwd, text.slice(1)), "utf8"))
  } catch (error) {
    throw new CliError(`--field ${name}: ${(error as Error).message}`)
  }
}

export const editorOf = (env: NodeJS.ProcessEnv) => env.VISUAL || env.EDITOR

/** The rows as the person left them. Throws with what is wrong with them. */
export function editTable(spec: InputSpec, editor: string, rows: Json | undefined): Json[] {
  const folder = mkdtempSync(join(tmpdir(), "openflow-table-"))
  const file = join(folder, "rows.csv")
  try {
    writeFileSync(file, tableToCsv(spec.columns!, rows))
    // $EDITOR may hold arguments, such as `code --wait`.
    const done = spawnSync("/bin/sh", ["-c", `${editor} "$1"`, "editor", file], { stdio: "inherit" })
    if (done.status !== 0) throw new Error(`the editor "${editor}" ended with ${done.status ?? done.signal}`)
    return tableFromCsv(spec.columns!, readFileSync(file, "utf8"))
  } finally { rmSync(folder, { recursive: true, force: true }) }
}
