// One turn of a conversation: asking the person, or having the agent reply or write the output.
import { journalHooks } from "../gateway/asks.ts"
import { outputContract, runAgent, type AgentJob } from "../run/exec/agent.ts"
import { ensureTree } from "../run/exec/worktree.ts"
import { offered } from "../run/exec/human.ts"
import { fail, messageOf } from "../run/exec/outcome.ts"
import { resumes } from "../def/config.ts"
import { borrowed, finishAttempt } from "../run/launch.ts"
import { unitKey } from "../run/fold.ts"
import type { Host, Live, Position } from "../run/live.ts"
import { scopeOf, type Scope } from "../run/scope.ts"
import { asked } from "../run/state/due.ts"
import type { AgentNode, ChatMessage, ChatNode, ChatState, HumanRequest, Json } from "../types.ts"
import { ignoresModel } from "../catalog/independence.ts"
import { chatOf, isFull, owes } from "./transcript.ts"

const RULES = "This is a conversation with a person. Each of your replies is shown to them as it is; they answer in the next message and end the conversation when they are satisfied. Reply in plain words and do not wait or ask with a tool."

function readable(value: Json, indent = ""): string {
  if (value === null || typeof value !== "object") return String(value)
  const entries = Array.isArray(value) ? value.map((v) => ["-", v] as const) : Object.entries(value).map(([k, v]) => [`${k}:`, v] as const)
  return entries.map(([key, v]) => `${indent}${key}${v !== null && typeof v === "object" ? `\n${readable(v, `${indent}  `)}` : ` ${readable(v)}`}`).join("\n")
}

/** What the person is shown when it is their turn. */
function question(node: ChatNode, chat: ChatState | undefined): string {
  if (chat?.error) return `${chat.ending ? "Writing the result" : "The reply"} failed: ${chat.error.message}`
  if (chat?.draft !== undefined) return `The result:\n${readable(chat.draft, "  ")}\nConfirm it with a choice, or say what to change.`
  const last = chat?.messages.findLast((m) => m.by === "agent")?.text
  if (chat && isFull(node, chat)) return `${last ?? ""}\nThe conversation reached its ${node.max_turns} replies: choose how it ends.`.trim()
  return last ?? `${node.title ?? node.id}: say something to begin.`
}

export function askPerson(host: Host, live: Live, node: ChatNode, at: Position) {
  const chat = chatOf(live.fold.run.nodes[node.id]!, at.index)
  const scope = scopeOf(live.fold, node.id, at.index)
  const now = host.now().toISOString()
  // A date or a name that cannot be rendered is left out: the conversation still goes on.
  let dates: ReturnType<typeof asked> = {}
  try { dates = asked(node, scope, chat?.since ?? now) } catch { /* left out */ }
  const turn = {
    turns: chat?.turns ?? 0,
    ...(chat && isFull(node, chat) ? { full: true } : {}),
    ...(chat?.error ? { error: chat.error.message } : {}),
    ...(chat?.draft !== undefined ? { draft: chat.draft } : {}),
    ...(chat?.ending ? { choice: chat.ending.choice } : {}),
    ...(!chat?.since || chat.error || chat.draft !== undefined ? { notify: true } : {}),
  }
  const request: HumanRequest = { prompt: question(node, chat), options: offered(node.options, scope), fields: {}, since: now, kind: "human", ...dates, chat: turn }
  host.emit(live, "node_waiting", { ...at, request })
}

const said = (messages: ChatMessage[]) => {
  const from = messages.findLastIndex((m) => m.by === "agent") + 1
  return messages.slice(from).map((m) => m.text)
}

const transcript = (messages: ChatMessage[]) => messages.map((m) => `### ${m.by === "agent" ? "You" : "The person"}\n\n${m.text}`).join("\n\n")

/** The person's words are put together here, after templates: they never pass through them. */
function turnOf(node: ChatNode, chat: ChatState): NonNullable<AgentJob["turn"]> {
  const ending = chat.ending && node.options.find((o) => o.id === chat.ending!.choice)
  const write = chat.ending
    ? `The person ended the conversation with "${ending?.label ?? chat.ending.choice}"${chat.ending.note ? ` and the note: ${chat.ending.note}` : ""}. Write its result from what was said.${chat.wrong === undefined ? "" : ` This result was shown to the person, who asked for the change in their last message: ${JSON.stringify(chat.wrong)}`}`
    : ""
  const last = chat.messages.length ? (chat.messages.at(-1)!.by === "person" ? "Reply to the person's last message." : "") : "Open the conversation."
  const history = chat.messages.length ? `## The conversation so far\n\n${transcript(chat.messages)}` : ""
  const fresh = said(chat.messages)
  return {
    said: fresh,
    replay: [history, write || last].filter(Boolean).join("\n\n"),
    next: write ? [...fresh, write, outputContract(node.output!)].join("\n\n") : fresh.join("\n\n") || "Go on.",
  }
}

export function launchChat(host: Host, live: Live, node: ChatNode, position: Position, scope: Scope) {
  const { root, providers, skillText, killGraceMs, stub } = host.options
  const config = host.options.config()
  const chat = chatOf(live.fold.run.nodes[node.id]!, position.index)
  // Nothing to answer yet: the person opens.
  if (chat ? !owes(node, chat) : node.opens === "person") return askPerson(host, live, node, position)
  const model = node.model ?? config.providers[node.provider]?.model
  const item = position.index === undefined ? undefined : live.fold.nodes[node.id]!.items?.[position.index]
  host.emit(live, "attempt_started", { ...position, model, ...(ignoresModel(config, node.provider) ? { model_unused: true } : {}), ...(item === undefined ? {} : { item }) })
  const stubbed = stub?.(node, position, scope)
  if (stubbed) return finishAttempt(host, live, position, stubbed)

  const tree = node.worktree_of === undefined ? undefined : borrowed(live.fold, node.worktree_of, position.index)
  if (node.worktree_of !== undefined && !tree) return finishAttempt(host, live, position, fail("no_worktree", `"${node.worktree_of}" has no worktree yet`, false))
  if (tree) {
    try { ensureTree(root, tree) } catch (e) { return finishAttempt(host, live, position, fail("worktree_failed", messageOf(e))) }
  }
  const provider = providers.get(node.provider)
  if (!provider) return finishAttempt(host, live, position, fail("unknown_provider", `no provider "${node.provider}"`, false))

  const now = chatOf(live.fold.run.nodes[node.id]!, position.index)!
  const writing = !!now.ending
  const run = live.fold.run
  const agent: AgentNode = {
    ...node, type: "agent", prompt: `${node.prompt}\n\n${RULES}`, output: writing ? node.output : undefined,
    isolation: "none", independent_of: [], session: "continue", options: {},
  }
  const stopped = live.fold.nodes[node.id]!.units[unitKey(position.index)]?.stopped
  const job: AgentJob = {
    root, config, node: agent, run: live.id, visit: position.visit, attempt: position.attempt, index: position.index, scope, provider, skillText,
    title: node.title ?? `${run.flow}: ${node.id}`, cwd: tree?.path ?? root, isolated: !!tree, others: {},
    // A command that cannot take a session would forget: it is told everything each time.
    session: resumes(config, node.provider) ? now.session : undefined, turn: turnOf(node, now),
    used: () => host.used(), resume: stopped && { doing: stopped.doing, cut: stopped.cut },
    refusal: (other) => host.refusal(live, node, other),
  }
  host.start(live, position, async (signal) => {
    const outcome = await runAgent({ ...job, journal: journalHooks(host, live, position, signal) }, signal)
    if (outcome.status !== "succeeded") return outcome
    const { output, ...rest } = outcome
    return writing ? { ...rest, draft: output ?? null } : { ...rest, reply: (output as { text: string }).text }
  })
}

/** What a finished conversation gives: what the agent wrote, and how and after how many turns it ended. */
export function chatResult(chat: ChatState, choice: string): Json {
  return { ...((chat.draft ?? {}) as Record<string, Json>), choice, turns: chat.turns }
}
