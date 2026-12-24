// `knowledge:` of the config: the sources by name.
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { at, knownKeys, Problems, Reader, readFlowFile, readYaml } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { references } from "../def/expr-parse.ts"
import { globProblem } from "../run/artifacts/glob.ts"
import type { Json, KnowledgeSource, Problem } from "../types.ts"

const NAME = /^[A-Za-z0-9_-]{1,64}$/
const BAD_NAME = "a source is named with letters, digits, - and _"

function source(problems: Problems, path: string, value: Json): KnowledgeSource | undefined {
  if (!isObject(value)) return void problems.error(path, "must be a map with `paths`, `kind` or `runs`")
  const given = ["paths", "kind", "runs"].filter((key) => Object.hasOwn(value, key))
  if (given.length !== 1) return void problems.error(path, "needs exactly one of `paths` (files), `kind` (records) and `runs` (a flow)")
  knownKeys(problems, path, value, given[0] === "kind" ? ["kind", "where", "fields"] : given)
  const reader = new Reader(problems, path, value)
  if (given[0] === "paths") {
    const paths = reader.strings("paths")
    if (!paths?.length) return void problems.error(at(path, "paths"), 'needs a list of globs, such as ["docs/**/*.md"]')
    paths.forEach((glob, i) => {
      const wrong = globProblem(glob)
      if (wrong) problems.error(at(at(path, "paths"), i), wrong)
    })
    return { paths: paths.filter((glob) => !globProblem(glob)) }
  }
  if (given[0] === "runs") {
    const runs = reader.string("runs")
    return runs ? { runs } : void problems.error(at(path, "runs"), "needs the name of a flow")
  }
  const kind = reader.string("kind")
  if (!kind) return void problems.error(at(path, "kind"), "needs the name of a kind of record")
  const where = reader.string("where")
  if (where !== undefined) {
    try { references(where) } catch (error) { problems.error(at(path, "where"), (error as Error).message) }
  }
  const fields = reader.strings("fields")
  if (fields && !fields.length) problems.error(at(path, "fields"), "needs at least one field, or leave it out to read all")
  return { kind, ...(where === undefined ? {} : { where }), ...(fields ? { fields } : {}) }
}

export function knowledgeConfig(problems: Problems, value: Json | undefined): Record<string, KnowledgeSource> | undefined {
  if (value === undefined || value === null) return
  if (!isObject(value)) return void problems.error("knowledge", "must be a map of name to source")
  return Object.fromEntries(Object.entries(value).flatMap(([name, raw]) => {
    const path = `knowledge.${name}`
    if (!NAME.test(name)) {
      problems.error(path, BAD_NAME)
      return []
    }
    const parsed = source(problems, path, raw)
    return parsed ? [[name, parsed]] : []
  }))
}

/** The sources kept one per file, `.flows/knowledge/<name>.yaml`. One the config names too is left to the config. */
export function knowledgeFiles(root: string, inline: Record<string, KnowledgeSource>): { sources: Record<string, KnowledgeSource>; problems: Problem[] } {
  let files: string[] = []
  try {
    files = readdirSync(join(root, ".flows", "knowledge")).filter((file) => file.endsWith(".yaml")).sort()
  } catch { /* none */ }
  const sources: Record<string, KnowledgeSource> = {}
  const found = files.flatMap((file): Problem[] => {
    const name = file.slice(0, -".yaml".length)
    const problems = new Problems()
    const read = readFlowFile(root, "knowledge", file)
    if ("error" in read) problems.error("", read.error)
    else {
      const raw = readYaml(problems, read.text)
      if (!NAME.test(name)) problems.error("", BAD_NAME)
      else if (Object.hasOwn(inline, name)) problems.warn("", `"${name}" is also under \`knowledge:\` in .flows/config.yaml, which wins: remove one of the two`)
      else if (raw) {
        const { version, ...rest } = raw
        if (version !== undefined && version !== 1) problems.error("version", "must be 1")
        const parsed = source(problems, "", rest)
        if (parsed) sources[name] = parsed
      }
    }
    problems.place()
    return problems.list.map((p) => ({ ...p, file: `.flows/knowledge/${file}` }))
  })
  return { sources, problems: found }
}
