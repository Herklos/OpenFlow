// `openflow run <flow> --dry`: the run happens in a private copy of the project. Reads are made, writes are listed.
import { didYouMean } from "../../def/check.ts"
import { loadConfig } from "../../def/index.ts"
import { changes, copyProject, look, passCosts } from "../../dry/copy.ts"
import { canBox, dryRun, loose } from "../../dry/engine.ts"
import { answerName, pathOf, steps, suffixes } from "../../dry/place.ts"
import type { Chosen, DryReport, RecordChange } from "../../dry/types.ts"
import { newId } from "../../host/inbox.ts"
import { usd } from "../../limits/price.ts"
import { createProviders, skillText } from "../../providers/index.ts"
import { Engine, readRun } from "../../run/index.ts"
import { checkFields } from "../../run/exec/human.ts"
import { defaultChoice } from "../../testing/steps.ts"
import type { FlowDef, FlowsConfig, Gesture, Json, LoadedFlow } from "../../types.ts"
import type { NeedItem } from "../../web/contract.ts"
import { CliError, headline, oneLine, pairs, type Context } from "../common.ts"
import { ask, follow, treeOf } from "../follow.ts"

type Dry = { root: string; config: FlowsConfig; flow: LoadedFlow; reached: LoadedFlow[]; inputs: Record<string, Json>; answers: string[]; json: boolean }

type Step = ReturnType<typeof steps>[number]

/** By the name given: the id of a step, or its path when the called flows have steps of the same name. */
function readAnswers(given: string[], all: Step[]): Map<string, Json> {
  const texts = Object.entries(pairs(given, "--answer"))
  const names = suffixes(all.map((step) => step.path))
  for (const [name] of texts) if (!names.includes(name)) throw new CliError(`--answer: no step "${name}" in ${[...new Set(all.map((step) => step.path))].join(", ")}${didYouMean(name.replaceAll(".", "/"), names)}`)
  return new Map(texts.map(([name, text]): [string, Json] => {
    let value: Json = text
    try { value = JSON.parse(text) as Json } catch { /* plain words */ }
    const mine = all.filter((step) => answerName(new Map(texts), step.path) === name)
    const asked = mine.filter((step) => step.node.type === "human")
    if (!asked.length) return [name, value]
    const choice = typeof value === "object" && value && !Array.isArray(value) ? value.choice : text
    const choices = (step: Step) => (step.node.type === "human" ? step.node.options.map((o) => o.id) : [])
    const wrong = asked.filter((step) => !choices(step).includes(String(choice)))
    if (wrong.length && wrong.length < mine.length) throw new CliError(`--answer ${name}: it names ${mine.map((step) => step.path).join(" and ")}, and "${String(choice)}" is no choice of ${wrong[0]!.path} (${choices(wrong[0]!).join(", ")}). Name one step: --answer ${mine.find((step) => !wrong.includes(step))!.path}=...`)
    if (wrong.length) throw new CliError(`--answer ${name}: choose one of ${choices(wrong[0]!).join(", ")}, or give {"choice": ..., "fields": {...}}`)
    return [name, typeof value === "object" ? value : { choice: text }]
  }))
}

const SHOWN = 20
const short = (value: Json | undefined, max = 100): string => (value === undefined || value === null || value === "" ? "nothing" : oneLine(typeof value === "string" ? value : JSON.stringify(value), max))
const at = (one: { node: string; index?: number }) => (one.index === undefined ? one.node : `${one.node}[${one.index}]`)
const MARK = { create: "+", update: "~", delete: "-" } as const

function recordLines(one: RecordChange): string[] {
  const head = `${MARK[one.change]} ${one.id}  ${oneLine(one.title)}`
  const fields = Object.entries(one.fields).filter(([, { to }]) => one.change === "update" || (to !== null && to !== ""))
  return [head, ...fields.map(([name, { from, to }]) => `    ${name}: ${one.change === "update" ? `${short(from)} -> ` : ""}${short(to)}`)]
}

function body(value: Json | undefined): string[] {
  if (value === undefined || value === null) return []
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2)
  const lines = text.split("\n")
  return [...lines.slice(0, 40).map((line) => `      ${oneLine(line, 300) === "" ? "" : line.replace(/\s*$/, "").slice(0, 300)}`), ...(lines.length > 40 ? [`      and ${lines.length - 40} more lines`] : [])]
}

export function dryLines(report: DryReport): string[] {
  const section = (head: string, lines: string[][]) => (lines.length ? ["", head, ...lines.slice(0, SHOWN).flat().map((line) => `  ${line}`), ...(lines.length > SHOWN ? [`  and ${lines.length - SHOWN} more`] : [])] : [])
  const files = (list: DryReport["files"]) => list.map((f) => [`${MARK[f.change]} ${f.path}`])
  const made_up = [...report.sent, ...report.not_run].filter((one) => one.stand_in).map((one) => one.node)
  const nothing = !report.sent.length && !report.records.length && !report.files.length && !report.branches.length
  const end = report.status === "succeeded" ? "it ran to its end" : report.status === "failed" ? `it failed${report.error?.node ? ` at ${report.error.node}` : ""}: ${oneLine(report.error?.message ?? "", 500)}` : report.left ?? `it stopped: ${report.status}`
  return [
    `dry run of ${report.flow}: ${end}${/[.?!]$/.test(end) ? "" : "."} Nothing was sent and the project is unchanged.`,
    ...section("would send:", report.sent.map((one) => [`${at(one)}: ${one.what}`, ...body(one.body)])),
    ...section("would change records:", report.records.map(recordLines)),
    ...section("would change files:", files(report.files)),
    ...section("would change branches:", files(report.branches)),
    ...(nothing && report.status === "succeeded" && !report.not_run.length ? ["", "it would send and change nothing"] : []),
    ...section("not run:", report.not_run.map((one) => [`${at(one)}: ${one.why}`])),
    ...section("would wait:", report.waits.map((one) => [`${one.node}: ${one.for === undefined ? `until ${one.until}` : `for ${one.for}`}`])),
    ...section("answered:", report.chosen.map((one) => [`${at(one)}: ${one.choice}${one.given ? "" : ` (nobody was asked${one.others.length ? `; try --answer ${one.node}=${one.others[0]}` : ""})`}`])),
    ...(made_up.length ? ["", `made up, so later steps may differ: the answer of ${[...new Set(made_up)].join(", ")}. Give a real one with --answer ${made_up[0]}='...'`] : []),
    ...(report.cost_usd ? ["", `models were asked for real: ${usd(report.cost_usd)}`] : []),
  ]
}

export async function runDry(context: Context, { root: project, config, flow, reached, inputs, answers: raw, json }: Dry): Promise<number> {
  const defs = reached.flatMap((f) => (f.def ? [f.def] : []))
  const flows = new Map(defs.map((d) => [d.name, d]))
  const all = steps(flows, flow.name)
  const answers = readAnswers(raw, all)
  for (const def of defs) for (const node of def.nodes) {
    const why = node.type === "chat" ? loose(node, config, canBox) : undefined
    if (why) throw new CliError(`"${node.id}" of ${def.name} is a conversation, and it cannot take part in a dry run: ${why}`)
  }
  context.err("dry run: working in a copy of the project")
  const paid = all.filter(({ path, node }) => (node.type === "agent" || node.type === "chat") && answerName(answers, path) === undefined && config.providers[node.provider]?.type !== "mock" && !loose(node, config, canBox)).map(({ path }) => path)
  if (paid.length) context.err(`the models of ${paid.join(", ")} are asked for real, and paid as in a real run. A step given its answer is not asked: --answer ${paid[0]}='...'`)
  const copy = copyProject(project, config)
  const { root, space } = copy
  const stop = new AbortController()
  const onSignal = () => stop.abort()
  process.on("SIGINT", onSignal)
  process.on("SIGTERM", onSignal)
  const settings = () => ({ ...loadConfig(root).config, worktrees_dir: undefined })
  const providers = createProviders(settings(), { root, env: { ...process.env, OPENFLOW_DRY: space }, log: context.err })
  const dry = dryRun({ root, space, config, answers, flows, now: Date.now })
  const engine = new Engine({ root, config: settings, providers, skillText: (name) => skillText(root, name), holdDue: true, dry })
  const id = newId()
  const chosen: Chosen[] = []
  const tty = !json && !!process.stdin.isTTY && !!process.stdout.isTTY
  const here = { ...context, cwd: root }
  const print = json ? context.err : context.out
  let cost: number | undefined
  /** Once: also when something goes wrong, what was paid is counted. */
  const settle = () => (cost ??= passCosts(root, project, config, treeOf(root, id).map((r) => r.id)))
  /** What is still at work is cancelled, not only left: no later host would count what it used. */
  const end = async () => {
    await engine.apply({ type: "cancel", run: id })
    await engine.close()
  }
  try {
    const before = look(root)
    const started = await engine.apply({ type: "start", flow: flow.name, inputs, run: id })
    if (!started.ok) throw new CliError(started.message)
    const answered = new Set<string>()
    const pathTo = (need: NeedItem) => pathOf((run) => readRun(root, run), readRun(root, need.run), need.node)
    /** Someone at the terminal is asked as in a real run; else the answer given, else the recommended one. */
    const reply = async (needs: NeedItem[]): Promise<Gesture | undefined> => {
      const need = needs[0]
      if (!need) return
      const path = pathTo(need)
      const key = `${need.run}/${need.node}/${need.index ?? ""}/${need.request.since}`
      const given = answers.get(answerName(answers, path) ?? "") as { choice: string; fields?: Record<string, Json>; note?: string } | undefined
      const others = need.request.options.map((o) => o.id)
      const note = (choice: string, hand: boolean) => chosen.push({ node: path, ...(need.index === undefined ? {} : { index: need.index }), choice, prompt: headline(need.request.prompt), given: hand, others: others.filter((o) => o !== choice) })
      if (tty && !given) {
        const gesture = await ask(here, need, stop.signal)
        if (gesture?.type === "decide") note(gesture.choice, true)
        return gesture
      }
      if (need.request.chat || answered.has(key)) return
      answered.add(key)
      const choice = given?.choice ?? defaultChoice(need.request)
      const fits = checkFields(need.request.fields, given?.fields ?? {}, need.request.options.find((o) => o.id === choice))
      if ("problem" in fits) {
        context.err(`${path}: ${choice} needs more: ${fits.problem}. Give it with --answer ${path}='{"choice":"${choice}","fields":{...}}'; its fields: ${Object.entries(need.request.fields ?? {}).map(([name, field]) => `${name} (${field.type})`).join(", ") || "none"}`)
        return
      }
      note(choice, !!given)
      return { type: "decide", run: need.run, node: need.node, ...(need.index === undefined ? {} : { index: need.index }), choice, note: given?.note ?? "", fields: given?.fields ?? {}, by: "owner" }
    }
    print(`${flow.name} (dry run)`)
    const { run, needs } = await follow(here, {
      root, id, print, signal: stop.signal, alive: () => true, ask: reply, lists: !json,
      decide: async (gesture) => { const done = await engine.apply(gesture); return done.ok ? undefined : done.message },
    })
    await end()
    const left = stop.signal.aborted ? "it was interrupted" : needs[0] ? `it stopped at the question of ${pathTo(needs[0])}: ${headline(needs[0].request.prompt)}` : run?.status === "paused" ? `it paused: ${oneLine(run.pause?.message ?? run.pause?.reason ?? "", 500)}` : undefined
    const report: DryReport = {
      flow: flow.name, status: run?.status ?? "queued", ...(run?.error ? { error: run.error } : {}), ...(run?.outputs === undefined ? {} : { outputs: run.outputs }),
      ...dry.notes, chosen, ...changes(root, before), cost_usd: Math.round(settle() * 1e6) / 1e6, ...(left ? { left } : {}),
    }
    if (json) context.out(JSON.stringify(report))
    else for (const line of ["", ...dryLines(report)]) context.out(line)
    return stop.signal.aborted ? 130 : run?.status === "succeeded" ? 0 : run?.status === "failed" || run?.status === "cancelled" ? 1 : 3
  } finally {
    await end()
    settle()
    await Promise.allSettled([...providers.values()].map((p) => p.close?.()))
    copy.remove()
    process.off("SIGINT", onSignal)
    process.off("SIGTERM", onSignal)
  }
}
