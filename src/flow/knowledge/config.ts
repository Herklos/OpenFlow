// `knowledge:` of the config: the sources by name.
import { at, knownKeys, type Problems, Reader } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { references } from "../def/expr-parse.ts"
import { globProblem } from "../run/artifacts/glob.ts"
import type { Json, KnowledgeSource } from "../types.ts"

const NAME = /^[A-Za-z0-9_-]{1,64}$/

function source(problems: Problems, path: string, value: Json): KnowledgeSource | undefined {
  if (!isObject(value)) return void problems.error(path, "must be a map with `paths`, `kind` or `runs`")
  const given = ["paths", "kind", "runs"].filter((key) => Object.hasOwn(value, key))
  if (given.length !== 1) return void problems.error(path, "needs exactly one of `paths` (files), `kind` (records) and `runs` (a flow)")
  knownKeys(problems, path, value, given[0] === "kind" ? ["kind", "where"] : given)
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
  return where === undefined ? { kind } : { kind, where }
}

export function knowledgeConfig(problems: Problems, value: Json | undefined): Record<string, KnowledgeSource> | undefined {
  if (value === undefined || value === null) return
  if (!isObject(value)) return void problems.error("knowledge", "must be a map of name to source")
  return Object.fromEntries(Object.entries(value).flatMap(([name, raw]) => {
    const path = `knowledge.${name}`
    if (!NAME.test(name)) {
      problems.error(path, "a source is named with letters, digits, - and _")
      return []
    }
    const parsed = source(problems, path, raw)
    return parsed ? [[name, parsed]] : []
  }))
}
