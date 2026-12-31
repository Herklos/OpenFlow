// Who a question is for, and whether this person may answer it. Used by the engine and by the page.
import type { HumanOption, HumanRequest, InputSpec, Json, Person } from "../types.ts"

export type People = Record<string, Person>
export type Approval = NonNullable<HumanRequest["approvals"]>[number]

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The people a text names, by id, name or group. Several stand with commas. */
export function named(people: People, text: string | undefined): string[] {
  const parts = (text ?? "").split(",").map((part) => part.trim()).filter(Boolean)
  return Object.keys(people).filter((id) => parts.some((part) => same(part, id) || same(part, people[id]!.name ?? "") || people[id]!.groups.some((group) => same(part, group))))
}

/** The one person a text names by id or name, not by group. An id comes first: it is what was kept before, and is nobody else's. */
export function onePerson(people: People, text: string): string | undefined {
  const typed = text.trim()
  const ids = Object.keys(people)
  const id = ids.find((one) => same(one, typed))
  if (id !== undefined) return id
  const found = ids.filter((one) => same(people[one]!.name ?? "", typed))
  return found.length === 1 ? found[0] : undefined
}

/**
 * The answer with the id at each `person` field that has a value, typed or proposed, and the first that names no one person.
 * Such a value is null in `fields`, so that a due date, which can not be refused, leaves it out. Without `people` as given.
 */
export function peopleFields(people: People | undefined, specs: Record<string, InputSpec>, given: Record<string, Json>): { fields: Record<string, Json>; problem?: { name: string; message: string } } {
  const fields = { ...given }
  let problem: { name: string; message: string } | undefined
  const all = Object.entries(people ?? {})
  for (const [name, spec] of Object.entries(specs)) {
    const value = Object.hasOwn(given, name) ? given[name] : spec.default
    if (!all.length || !spec.person || typeof value !== "string") continue
    const id = value.trim() ? onePerson(people!, value) : ""
    fields[name] = id ?? null
    if (id !== undefined) continue
    const can = all.slice(0, 20).map(([one, person]) => (person.name ? `${person.name} (${one})` : one)).join(", ")
    problem ??= { name, message: `"${value.slice(0, 100)}" does not name one person: give the id or the name of one of ${can}${all.length > 20 ? ` and ${all.length - 20} more` : ""}` }
  }
  return { fields, ...(problem ? { problem } : {}) }
}

export const nameOf = (people: People | undefined, id: string) => (people && Object.hasOwn(people, id) ? people[id]!.name ?? id : id)

export const approvalsOf = (option: HumanOption | undefined) => option?.approvals ?? 1

/** Whether an option with `alone` is the one owner's to choose: the config names nobody. */
export const aloneNow = (people: People | undefined, option: HumanOption) => !!option.alone && !Object.keys(people ?? {}).length

/** The option as a question carries it: for one owner as if it had no `approvals`. */
export function askedOption(people: People | undefined, option: HumanOption): HumanOption {
  const { alone, approvals, ...plain } = option
  return approvals === undefined || aloneNow(people, option) ? plain : { ...plain, approvals }
}

/** A question asked of one owner carries no `approvals`, but the option as written still takes no rule, no due date and not the owner agent, which is a model and not the owner. */
export function unattended(written: HumanOption | undefined, by: string): Refused | undefined {
  if (approvalsOf(written) > 1 && ["rule", "due", "gateway", "owner_agent"].includes(by)) return { error: "sign_in", message: `"${written!.id}" asks for ${written!.approvals} people: a person has to choose it` }
}

/** Written as `assignee`, this opens a question to everybody. */
export const ANYONE = "anyone"

/** Who may answer: undefined is anyone. Where the names leave nobody (the field they come from is empty, one is misspelled, or `except` takes out the only one), those who manage step in. */
export function answerers(people: People | undefined, request: Pick<HumanRequest, "assignee" | "except">): string[] | undefined {
  if (!people) return
  const given = request.assignee !== undefined
  const not = named(people, request.except)
  if (!given && !not.length) return
  const left = (ids: string[]) => ids.filter((id) => !not.includes(id))
  const may = left(given ? named(people, request.assignee) : Object.keys(people))
  return may.length ? may : left(Object.keys(people).filter((id) => people[id]!.manage))
}

type Refused = { error: "not_yours" | "sign_in" | "no_people" | "already_approved"; message: string }

const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0] ?? "nobody")

/** Why `by` may not give this answer. `by` is a person's id, or who else answers: the owner, a rule, a due date. */
export function refused(people: People | undefined, request: HumanRequest, by: string, option?: HumanOption): Refused | undefined {
  const many = approvalsOf(option)
  const person = people && Object.hasOwn(people, by) ? by : undefined
  if (many > 1) {
    if (!people) return { error: "no_people", message: `"${option!.id}" needs ${many} people: name them under \`people:\` in .flows/config.yaml` }
    if (!person) return { error: "sign_in", message: `"${option!.id}" needs ${many} people, so OpenFlow has to know who you are: openflow people says how` }
  }
  // Written by the owner of the project: a rule and a due date stand for no person.
  if (by === "rule" || by === "due" || by === "gateway") return
  const may = answerers(people, request)
  if (may && !may.length) return { error: "not_yours", message: `nobody may answer this: ${[request.assignee ? `it is for "${request.assignee}"` : request.assignee === undefined ? "" : "it names nobody", request.except ? `not for "${request.except}"` : ""].filter(Boolean).join(", ")}, and nobody else has \`manage: true\`. Change \`people\` in .flows/config.yaml` }
  if (may && !person) return { error: "sign_in", message: `this question is for ${listed(may.map((id) => nameOf(people, id)))}, and OpenFlow does not know who you are: openflow people says how` }
  if (may && !may.includes(person!)) return { error: "not_yours", message: `${nameOf(people, person!)} may not answer this: it is for ${listed(may.map((id) => nameOf(people, id)))}` }
  if (many > 1 && request.approvals?.some((a) => a.by === person && a.choice === option!.id)) return { error: "already_approved", message: `${nameOf(people, person!)} has already chosen "${option!.id}": it needs ${many} different people` }
}

/** The approvals an option has with this one. One given for other values does not count: nobody approves what they have not read. */
export function counted(request: HumanRequest, next: Approval): Approval[] {
  const like = (a: Approval) => a.choice === next.choice && JSON.stringify(a.fields) === JSON.stringify(next.fields)
  return [...(request.approvals ?? []).filter((a) => like(a) && a.by !== next.by), next]
}

/** The question for the next person: with the values that were approved. */
export function withApprovals(request: HumanRequest, approvals: Approval[]): HumanRequest {
  const given = approvals.at(-1)?.fields ?? {}
  const fields = Object.fromEntries(Object.entries(request.fields).map(([name, spec]) => [name, Object.hasOwn(given, name) ? { ...spec, default: given[name] as Json } : spec]))
  return { ...request, fields, approvals }
}

/** "approve: 1 of 2, by Ana". Empty when nobody has approved yet. */
export function approvedLine(people: People | undefined, request: HumanRequest): string {
  const last = request.approvals?.at(-1)
  const option = last && request.options.find((o) => o.id === last.choice)
  return option ? `${option.label}: ${request.approvals!.length} of ${approvalsOf(option)}, by ${request.approvals!.map((a) => nameOf(people, a.by)).join(", ")}` : ""
}

/** Whether the question waits for this person: anyone's does, one they approved already does not. */
export const forMe = (people: People, request: HumanRequest, me: string): boolean =>
  (answerers(people, request)?.includes(me) ?? true) && !request.approvals?.some((a) => a.by === me)
