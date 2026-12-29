// What a phone may see of the questions that wait, and what an answer would set off.
import { createHash } from "node:crypto"
import { withChanged } from "../attach/web.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import { writeAfter } from "../rules/effects.ts"
import { callers, flowMap } from "../rules/judge.ts"
import { checkFields } from "../run/exec/human.ts"
import { readNeeds, readRun } from "../run/index.ts"
import type { HumanNode, HumanRequest, InputSpec, Json } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"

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

function deskOnly(need: NeedItem, node: HumanNode | undefined): string | undefined {
  const { request } = need
  if (request.chat) return "a conversation goes on at the desk"
  if (request.kind === "interrupted") return "a step was cut off: look at it at the desk"
  if (node?.phone === false) return "this flow keeps the question at the desk"
  const field = Object.entries(request.fields).find(([, spec]) => spec.required && !editable(spec) && spec.default === undefined)
  if (field) return `"${field[1].title ?? field[0]}" is filled in at the desk`
}

/** The question as asked, its files as they are now. An answer names it, so any change makes it another question. */
const idOf = (need: NeedItem) =>
  createHash("sha256").update(JSON.stringify([need.run, need.node, need.index ?? null, need.request])).digest("base64url")

function view(root: string, need: NeedItem): PhoneQuestion | undefined {
  const run = readRun(root, need.run)
  if (!run) return
  const def = run.def.nodes.find((n) => n.id === need.node)
  const { request } = need
  const base = { id: idOf(need), run: need.run, node: need.node, ...(need.index === undefined ? {} : { index: need.index }), since: request.since, flow: run.def.title ?? run.flow, step: need.node_title ?? need.node }
  const desk = deskOnly(need, def?.type === "human" ? def : undefined)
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

export type Given = { choice: string; note: string; fields: Record<string, Json> }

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

/** Worked out from the flow, not from what an agent wrote: what choosing this can send or change before the next question. */
export function setsOff(root: string, question: PhoneQuestion, { choice, note, fields }: Given): string | undefined {
  if (question.call) return choice === "allow" ? `This sends the call to "${question.call.connection}" as shown.` : undefined
  const run = readRun(root, question.run)
  const node = run?.def.nodes.find((n) => n.id === question.node)
  const request = need(root, question)?.request
  const checked = request && checkFields(request.fields, fields)
  if (!run || node?.type !== "human" || !checked || "problem" in checked) return
  const flows = flowMap(loadFlows(root, loadConfig(root).config))
  const write = writeAfter(root, flows, run.def, node, choice, callers(root, { run }), "you", { note, fields: checked.fields })
  return write && `This can ${write.replace(/^leads/, "lead")}.`
}
