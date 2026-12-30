// What a dry run does in place of a step that would reach outside its copy.
import { sandboxStatus } from "../../sandbox.ts"
import { renderTemplate } from "../def/index.ts"
import { fail, messageOf, type Outcome } from "../run/exec/outcome.ts"
import { textOf, type Scope } from "../run/scope.ts"
import { waitUntil } from "../run/state/due.ts"
import { defaultOutput } from "../testing/steps.ts"
import type { FlowDef, FlowNode, FlowsConfig, Json } from "../types.ts"
import { arrived, describe, standIn } from "../waits/look.ts"
import { answerName, type Place } from "./place.ts"
import type { DryReport, DryRun } from "./types.ts"

export type Notes = Pick<DryReport, "sent" | "not_run" | "waits">

/** Whether scripts and the commands of agents can be kept in the copy here. */
export const canBox = () => sandboxStatus({ network: "deny" }) === "on"

/** Why a model that acts by itself cannot be held inside the copy. */
export function loose(node: Extract<FlowNode, { type: "agent" | "chat" }>, config: FlowsConfig, boxed: () => boolean): string | undefined {
  const provider = config.providers[node.provider]
  if (provider?.type === "command") return `an agent of a command (${node.provider}) cannot be kept from writing elsewhere`
  if (provider?.type !== "opencode" || node.access === "none") return
  if (provider.url) return "its opencode server was started by someone else, so its tools cannot be held back"
  if (!boxed()) return "there is no sandbox here to hold its commands"
}

export function dryRun({ root, space, config, flows, answers, now }: { root: string; space: string; config: FlowsConfig; flows: Map<string, FlowDef>; answers: Map<string, Json>; now: () => number }): DryRun & { notes: Notes } {
  const notes: Notes = { sent: [], not_run: [], waits: [] }
  let known: boolean | undefined
  const boxed = () => (known ??= canBox())

  const given = (node: FlowNode, { path }: Place): { output: Json; stand_in?: true } => {
    const answer = answers.get(answerName(answers, path) ?? "")
    if (answer === undefined) return { output: defaultOutput(node, flows), stand_in: true }
    // An answer is often only what the flow reads: the body of a reply, what a script printed.
    if (node.type === "http" && !(answer && typeof answer === "object" && "body" in answer)) return { output: { status: 200, headers: {}, body: answer } }
    if (node.type === "script" && node.output_as !== "json" && typeof answer === "string") return { output: { stdout: answer, stderr: "", exit_code: 0 } }
    if ((node.type === "agent" && !node.output) && typeof answer === "string") return { output: { text: answer } }
    return { output: answer }
  }
  const outcome = (node: FlowNode, place: Place): { outcome: Outcome; stand_in?: true } => {
    const { output, stand_in } = given(node, place)
    return { outcome: { status: "succeeded", output, ...(node.type === "script" ? { exit_code: 0 } : {}) }, ...(stand_in ? { stand_in } : {}) }
  }
  const here = ({ path, index }: Place) => ({ node: path, ...(index === undefined ? {} : { index }) })

  return {
    space, notes,
    instead(node, scope, place) {
      if (node.type === "human" || node.type === "set") return
      if (node.type === "wait" && node.for) {
        let what: string
        try { what = describe(node.for, scope) } catch (e) { return fail("template_failed", messageOf(e)) }
        const now = answerName(answers, place.path) === undefined ? standIn(root, node.for, scope) : undefined
        notes.waits.push({ node: place.path, for: what })
        return now === undefined ? outcome(node, place).outcome : { status: "succeeded", output: arrived(node.for, now) }
      }
      if (node.type === "wait") {
        try { notes.waits.push({ node: place.path, until: waitUntil(node, scope, now()) }) } catch (e) { return fail("template_failed", messageOf(e)) }
        return { status: "succeeded", output: null }
      }
      const why = node.type === "script" && !node.sandbox ? "it runs outside the sandbox"
        : node.type === "script" && !boxed() ? "there is no sandbox here to hold it"
        : node.type === "agent" || node.type === "chat" ? loose(node, config, boxed) : undefined
      const write = (node.type === "http" && !["GET", "HEAD"].includes(node.method)) || (node.type === "tool" && node.effect !== "read")
      if (why === undefined && (write || answerName(answers, place.path) === undefined)) return
      if (node.type === "script" && node.run !== undefined && why !== undefined) {
        // Shown as it would run, and a mistake in it is found.
        try { renderTemplate(node.run, scope, { shell: true }); for (const arg of node.args) textOf(renderTemplate(arg, scope)) } catch (e) { return fail("script_setup", messageOf(e), false) }
      }
      const made = outcome(node, place)
      notes.not_run.push({ ...here(place), why: made.stand_in ? why! : "its answer was given", ...(made.stand_in ? { stand_in: true } : {}) })
      return made.outcome
    },
    withhold: (node, place) => ({ what, body }) => {
      const made = outcome(node, place)
      notes.sent.push({ ...here(place), what, ...(body === undefined ? {} : { body }), ...(made.stand_in ? { stand_in: true } : {}) })
      return made.outcome
    },
    noteCall(place, what, body) {
      notes.sent.push({ ...here(place), what, body })
    },
  }
}
