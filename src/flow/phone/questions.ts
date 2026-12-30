// What a phone may see of the questions that wait, and what an answer would set off.
import { createHash } from "node:crypto"
import { loadConfig } from "../def/index.ts"
import { answerers, approvalsOf, type People } from "../people/may.ts"
import { shownNow } from "../attach/shown.ts"
import { withChanged } from "../attach/web.ts"
import { checkFields } from "../run/exec/human.ts"
import { readNeeds, readRun } from "../run/index.ts"
import type { HumanNode, HumanRequest, InputSpec, Json } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"
import { ahead, type Ahead, type Given } from "./ahead.ts"

export type PhoneField = { name: string; title: string; type: string; required: boolean; value?: Json; choices?: Json[]; unit?: string; long?: boolean; description?: string; uncertain?: boolean; /** Shown, and sent as proposed. */ fixed?: boolean }
export type PhoneQuestion = {
  id: string; run: string; node: string; index?: number; since: string
  flow: string; step: string
  /** Why it waits for the desk. Nothing else of the question is given then. */
  desk?: string
  title?: string; prompt?: string; assignee?: string; due?: string
  options?: { id: string; label: string; description?: string; recommended?: boolean; requires?: string[] }[]
  fields?: PhoneField[]
  files?: { name: string; size?: number; changed?: boolean; missing?: boolean }[]
  more_files?: number
  /** The write an agent asks to make, with its exact arguments. */
  call?: HumanRequest["call"]
}

const editable = (spec: InputSpec) => (spec.type === "string" && !spec.kind) || spec.type === "number" || spec.type === "boolean"

function deskOnly(need: NeedItem, node: HumanNode | undefined, people: People | undefined): string | undefined {
  const { request } = need
  if (request.chat) return "a conversation goes on at the desk"
  if (request.kind === "interrupted") return "a step was cut off: look at it at the desk"
  // A phone is paired with the project, not with a person.
  if (people && (answerers(people, request) || request.options.some((o) => approvalsOf(o) > 1))) return "only some people may answer this: they sign in at the desk"
  if (node?.phone === false) return "this flow keeps the question at the desk"
  const field = Object.entries(request.fields).find(([, spec]) => spec.required && !editable(spec) && spec.default === undefined)
  if (field) return `"${field[1].title ?? field[0]}" is filled in at the desk`
}

/** The question as asked, and what its files hold now. An answer names it, so any change makes it another question. */
const idOf = (need: NeedItem, files: (string | null)[]) =>
  createHash("sha256").update(JSON.stringify([need.run, need.node, need.index ?? null, need.request, files])).digest("base64url")

function view(root: string, need: NeedItem): PhoneQuestion | undefined {
  const run = readRun(root, need.run)
  if (!run) return
  const def = run.def.nodes.find((n) => n.id === need.node)
  const { request } = need
  const base = { id: idOf(need, shownNow(root, need.run, run.nodes, request.shown ?? [])), run: need.run, node: need.node, ...(need.index === undefined ? {} : { index: need.index }), since: request.since, flow: run.def.title ?? run.flow, step: need.node_title ?? need.node }
  const desk = deskOnly(need, def?.type === "human" ? def : undefined, loadConfig(root).config.people)
  if (desk) return { ...base, desk }
  return {
    ...base,
    ...(run.title ? { title: run.title } : {}), prompt: request.prompt,
    ...(request.assignee ? { assignee: request.assignee } : {}), ...(request.due ? { due: request.due } : {}),
    options: request.options.map(({ id, label, description, recommended, requires }) => ({ id, label, ...(description ? { description } : {}), ...(recommended ? { recommended } : {}), ...(requires ? { requires } : {}) })),
    fields: Object.entries(request.fields).map(([name, spec]): PhoneField => ({
      name, title: spec.title ?? name, type: spec.type, required: !!spec.required,
      ...(spec.default === undefined ? {} : { value: spec.default }), ...(spec.enum ? { choices: spec.enum } : {}), ...(spec.unit ? { unit: spec.unit } : {}),
      ...(spec.format === "multiline" ? { long: true } : {}), ...(spec.description ? { description: spec.description } : {}),
      ...(request.uncertain?.includes(name) ? { uncertain: true } : {}), ...(editable(spec) ? {} : { fixed: true }),
    })),
    ...(request.shown ? { files: request.shown.map(({ name, size, changed, missing }) => ({ name, ...(size === undefined ? {} : { size }), ...(changed ? { changed } : {}), ...(missing ? { missing } : {}) })) } : {}),
    ...(request.shown_more ? { more_files: request.shown_more } : {}),
    ...(request.call ? { call: request.call } : {}),
  }
}

export const questions = (root: string): PhoneQuestion[] =>
  withChanged(root, readNeeds(root)).flatMap((need) => view(root, need) ?? [])

const need = (root: string, q: PhoneQuestion) => readNeeds(root).find((n) => n.run === q.run && n.node === q.node && n.index === q.index)

/** Why an answer cannot be taken, or undefined. The host checks again. */
export function refusal(root: string, question: PhoneQuestion, given: Given): string | undefined {
  const request = need(root, question)?.request
  const option = request?.options.find((o) => o.id === given.choice)
  if (!request || !option) return "this choice is not offered"
  for (const name of Object.keys(given.fields)) if (question.fields!.find((f) => f.name === name)?.fixed) return `"${name}" is changed at the desk`
  const checked = checkFields(request.fields, given.fields, option)
  return "problem" in checked ? checked.problem : undefined
}

export function setsOff(root: string, question: PhoneQuestion, given: Given): Ahead {
  const request = need(root, question)?.request
  return request ? ahead(root, question, request, given) : { then: "OpenFlow cannot tell what this sets off." }
}
