// `files`: the artifacts of a run and its subflows, and a copy of them.
import { copyFileSync, mkdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { artifactFile, artifactsOf } from "../../run/artifacts/read.ts"
import { CliError, clean, findRun, parse, projectRoot, USAGE, type Command } from "../common.ts"
import { treeOf } from "../follow.ts"

export const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

export const files: Command = (context, argv) => {
  const args = parse(argv, { copy: "string", json: "boolean" }, 1, 1, USAGE.files)
  const root = projectRoot(context.cwd)
  const run = findRun(root, args.args[0]!)
  const found = treeOf(root, run.id).flatMap(artifactsOf)
  if (args.flag("json") && args.text("copy") === undefined) {
    context.out(JSON.stringify({ run: run.id, files: found }, null, 2))
    return 0
  }
  if (!found.length) {
    context.out(`${run.id} has no files: a node keeps them when it lists them under \`artifacts\``)
    return 0
  }
  const to = args.text("copy")
  if (to === undefined) {
    for (const a of found) {
      const item = a.index === undefined ? "" : ` item ${a.index}`
      context.out(`${a.run === run.id ? "" : `${a.run} `}${a.node}${item}  ${clean(a.name)}  ${size(a.size)}`)
    }
    context.out(`\nopenflow files ${run.id} --copy <dir> copies them`)
    return 0
  }
  const target = resolve(context.cwd, to)
  let copied = 0
  for (const a of found) {
    const source = artifactFile(root, a)
    if (!source) {
      context.err(`${a.node}: ${clean(a.name)} is no longer in the run's folder`)
      continue
    }
    // Two items, or two subflows, may keep a file of the same name.
    const file = join(target, a.run === run.id ? "" : a.run, a.node, a.index === undefined ? "" : String(a.index), a.name)
    try {
      mkdirSync(dirname(file), { recursive: true })
      copyFileSync(source, file)
    } catch (e) {
      throw new CliError(`cannot copy to ${file}: ${(e as Error).message}`)
    }
    context.out(file)
    copied++
  }
  return copied === found.length ? 0 : 1
}
