// `people` of .flows/config.yaml.
import { at, knownKeys, Reader, type Problems } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { NodeContext } from "../def/nodes.ts"
import type { FlowsConfig, HumanOption, Json, Person } from "../types.ts"
import { aloneNow, ANYONE, answerers, named } from "./may.ts"

/** Names OpenFlow writes itself where it says who answered. */
const TAKEN = new Set(["owner", "you", "owner_agent", "rule", "due", "gateway", "agent", "person", ANYONE])

export function parsePeople(problems: Problems, raw: Json | undefined): FlowsConfig["people"] {
  if (raw === undefined) return
  if (!isObject(raw)) return void problems.error("people", "must be a map such as {ana: {name: Ana Ruiz, groups: [finance]}}")
  const logins = new Set<string>()
  return Object.fromEntries(Object.entries(raw).flatMap(([id, value]): [string, Person][] => {
    const path = `people.${id}`
    const bad = (why: string) => { problems.error(path, why); return [] }
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(id)) return bad("an id has lower-case letters, digits, - and _, and starts with a letter")
    if (TAKEN.has(id)) return bad(`"${id}" is a word OpenFlow uses itself: take another id`)
    if (value !== null && !isObject(value)) return bad("needs a map with `name`, `groups`, `login` and `manage`, all optional")
    knownKeys(problems, path, value ?? {}, ["name", "groups", "login", "manage"])
    const reader = new Reader(problems, path, value ?? {})
    const [name, login] = [reader.string("name"), reader.string("login")]
    const groups = reader.strings("groups") ?? []
    for (const text of [name ?? "", ...groups]) if (text.includes(",")) problems.error(path, `"${text}" holds a comma, which stands between two names`)
    if (login !== undefined && logins.has(login)) problems.error(at(path, "login"), `"${login}" is the login of another person too`)
    if (login !== undefined) logins.add(login)
    return [[id, { ...(name ? { name } : {}), groups, ...(login ? { login } : {}), ...(reader.boolean("manage") ? { manage: true } : {}) }]]
  }))
}

/** Warns of a question that nobody, or too few, could answer. */
export function checkPeople(ctx: NodeContext, path: string, reader: Reader, options: HumanOption[]): void {
  const { people } = ctx.config
  const text = (key: "assignee" | "except") => {
    const value = reader.string(key)
    return value?.includes("{{") ? undefined : value
  }
  const [whom, except] = [text("assignee"), text("except")]
  const assignee = whom?.trim().toLowerCase() === ANYONE ? undefined : whom
  if (people) {
    for (const [key, value] of [["assignee", assignee], ["except", except]] as const) {
      for (const part of value?.split(",").map((one) => one.trim()).filter(Boolean) ?? []) {
        if (!named(people, part).length) ctx.problems.warn(at(path, key), `"${part}" is nobody in \`people\` of .flows/config.yaml, so ${key === "except" ? "it keeps nobody out" : named(people, value).length ? "only the others may answer" : "only those with `manage: true` may answer"}`)
      }
    }
  }
  const may = answerers(people, { assignee, except })?.length ?? Object.keys(people ?? {}).length
  options.forEach((option, i) => {
    if (option.approvals && option.approvals > may && !aloneNow(people, option)) ctx.problems.warn(at(path, `options.${i}.approvals`), people ? `needs ${option.approvals} people and only ${may} may answer` : "needs `people` in .flows/config.yaml: until then nobody can choose it")
  })
}
