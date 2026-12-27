// The steps of one conversion, in a scratch folder of their own: the programs see a copy, never the project's file.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FileError } from "../paths.ts"
import { OUTPUT_MAX, runProgram, type Box } from "./exec.ts"
import type { Step } from "./programs.ts"

export type Output = { name: string; data: Buffer }

export async function withScratch<T>(work: (scratch: string) => Promise<T>): Promise<T> {
  const scratch = mkdtempSync(join(tmpdir(), "openflow-convert-"))
  try { return await work(scratch) } finally { rmSync(scratch, { recursive: true, force: true }) }
}

/** An argument whose placeholder has no value is left out. */
function fill(command: string[], values: Record<string, string | undefined>): string[] {
  const out: string[] = []
  for (const arg of command) {
    let gone = false
    const filled = arg.replace(/\{(file|scratch|outdir|out|template|title|lang|pages)\}/g, (all, key: string) => {
      if (values[key] === undefined) gone = true
      return values[key] ?? all
    })
    if (!gone) out.push(filled)
    // Without a language its flag goes too, else it would take the next argument.
    else if (arg === "{lang}" && /^(-l|--lang)$/.test(out.at(-1) ?? "")) out.pop()
  }
  return out
}

function take(path: string, program: string): Buffer {
  if (!existsSync(path)) throw new FileError("converter_failed", `${program} wrote nothing`)
  if (statSync(path).size > OUTPUT_MAX) throw new FileError("converter_failed", `${program} gave more than ${OUTPUT_MAX / 1024 / 1024} MB`)
  return readFileSync(path)
}

/** What the last step gave: what it printed, or the files it wrote. */
export async function convertWith(steps: Step[], box: Box, values: { file: string; template?: string; title?: string; lang?: string; pages?: string }, most = Infinity): Promise<Output[]> {
  let printed: Buffer = Buffer.alloc(0)
  const outdir = join(box.scratch, "out")
  for (const step of steps) {
    const named = step.out && !step.out.includes("*") ? join(box.scratch, step.out) : undefined
    const inDir = step.command.some((a) => a.includes("{outdir}"))
    if (inDir) mkdirSync(outdir, { recursive: true })
    printed = await runProgram(fill(step.command, { ...values, scratch: box.scratch, outdir, out: named }), box)
    const program = step.command[0]!.split("/").at(-1)!
    if (!step.out) continue
    if (step.out.includes("*")) {
      const files = existsSync(outdir) ? readdirSync(outdir).sort((a, b) => a.localeCompare(b, "en", { numeric: true })) : []
      if (!files.length) throw new FileError("converter_failed", `${program} wrote nothing`)
      return files.slice(0, most).map((name) => ({ name, data: take(join(outdir, name), program) }))
    }
    const path = inDir ? join(outdir, step.out) : named!
    const data = take(path, program)
    if (step === steps.at(-1)) return [{ name: step.out, data }]
  }
  return [{ name: "", data: printed }]
}
