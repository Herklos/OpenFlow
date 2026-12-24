// The only OpenFlow file that opencode loads. It never runs the engine: reads go through the files under .flows/,
// writes are gesture files in .flows/inbox/ that the process holding .flows/.lock applies.
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { boardRoot } from "../root.ts"
import { effectiveSandboxDirs, ENV_NAME, protectedPaths, readDenies, sandboxEnv, sandboxStatus, shellEffect, wrapShell, writesProtected, type Rule } from "../sandbox.ts"
import { loadConfig, loadFlows } from "./def/index.ts"
import { listRuns, readRun } from "./run/index.ts"
import type { Gesture, RunState } from "./types.ts"

const str = (description: string) => ({ type: "string", description })
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false })
const refusal = (error: string, message: string) => new Error(JSON.stringify({ error, message }))

const runId = () => {
  const stamp = new Date().toISOString().replace(/[-:]/g, "")
  return `r-${stamp.slice(0, 8)}-${stamp.slice(9, 15)}-${randomBytes(2).toString("hex")}`
}

export function writeGesture(root: string, gesture: Gesture): string {
  const inbox = join(root, ".flows", "inbox")
  mkdirSync(inbox, { recursive: true })
  const name = `${Date.now()}-${randomBytes(4).toString("hex")}.json`
  const temp = join(inbox, `.${name}.tmp`)
  writeFileSync(temp, JSON.stringify(gesture), { flag: "wx" })
  renameSync(temp, join(inbox, name))
  return name
}

const brief = (run: RunState) => ({ id: run.id, flow: run.flow, title: run.title, status: run.status, created_at: run.created_at, ended_at: run.ended_at })

const needs = (run: RunState) => Object.values(run.nodes).filter((n) => n.status === "waiting" && n.request)
  .map((n) => ({ run: run.id, flow: run.flow, node: n.id, kind: n.request!.kind, prompt: n.request!.prompt, options: n.request!.options, fields: n.request!.fields, since: n.request!.since }))

function findRun(root: string, id: string): RunState {
  // The id becomes a path: only the documented shape is read.
  const run = /^r-\d{8}-\d{6}-[0-9a-f]{4}$/.test(id) ? readRun(root, id) : undefined
  if (!run) throw refusal("unknown_run", `no run ${id}`)
  return run
}

/** Variables the sandboxed shell keeps: the engine's and those the provider names as the node's own. */
const nodeEnv = (env: Record<string, string | undefined>): string[] =>
  ["OPENFLOW_*", ...(env.OPENFLOW_ENV ?? "").split(",").filter((n) => n !== "*" && ENV_NAME.test(n))]

/** True for the session of a flow agent node, or of one of its subagents. Unreadable counts as true. */
export async function isNodeSession(root: string, sessionID: string, get: (id: string) => Promise<any>): Promise<boolean> {
  const chain: string[] = []
  for (let id: string | undefined = sessionID; id;) {
    if (chain.length >= 20 || chain.includes(id)) return true
    chain.push(id)
    let session: any
    try { session = await get(id) } catch { return true }
    session = session?.data ?? session
    if (!session || session.metadata?.openflow) return true
    id = session.parentID
  }
  return listRuns(root).some((run) => Object.values(run.nodes).some((n) => n.attempts.some((a) => a.session && chain.includes(a.session))))
}

export default {
  id: "openflow",
  async setup(ctx: any) {
    const locationDir: string = ctx.location.directory
    const root = boardRoot(locationDir)
    const flowsDir = join(root, ".flows")
    const owner = async (tool: string, c: any) => {
      if (c.agent !== "owner") throw refusal("owner_only", `${tool} is for the owner agent only. Wait for the owner.`)
      if (await isNodeSession(root, String(c.sessionID), (sessionID) => ctx.session.get({ sessionID })))
        throw refusal("node_session", `A flow node's session cannot use ${tool}.`)
    }

    const tools: { name: string; description: string; input: object; run: (input: any, c: any) => unknown }[] = [
      {
        name: "flow_list", description: "List the flows of this project with their inputs and problems.", input: obj({}),
        run: () => {
          const { config, problems } = loadConfig(root)
          return { problems, flows: loadFlows(root, config).map((f) => ({ name: f.name, title: f.def?.title, description: f.def?.description, inputs: f.def?.inputs, problems: f.problems })) }
        },
      },
      {
        name: "flow_runs", description: "List runs, newest first.",
        input: obj({ flow: str("Only this flow"), status: str("Only this run status"), limit: { type: "integer", minimum: 1, maximum: 200 } }),
        run: (i) => ({
          runs: listRuns(root).filter((r) => (!i.flow || r.flow === i.flow) && (!i.status || r.status === i.status))
            .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, i.limit ?? 30).map(brief),
        }),
      },
      {
        name: "flow_status", description: "State of one run: nodes, errors, outputs and what waits for a person.", input: obj({ run: str("Run id") }, ["run"]),
        run: (i) => {
          const run = findRun(root, i.run)
          return {
            ...brief(run), inputs: run.inputs, outputs: run.outputs, error: run.error, usage: run.usage, needs: needs(run),
            nodes: Object.values(run.nodes).map((n) => ({ id: n.id, status: n.status, visit: n.visit, error: n.error, output: n.output, model: n.model, items: n.items, children: n.children.length ? n.children : undefined })),
          }
        },
      },
      {
        name: "flow_needs", description: "Every node that waits for a person.", input: obj({}),
        run: () => ({ needs: listRuns(root).flatMap(needs) }),
      },
      {
        name: "flow_start", description: "Ask the host to start a run of a flow.",
        input: obj({ flow: str("Flow name"), inputs: { type: "object" }, title: str("Run title") }, ["flow"]),
        run: (i) => {
          const found = loadFlows(root, loadConfig(root).config).find((f) => f.name === i.flow)
          if (!found) throw refusal("unknown_flow", `no flow ${i.flow}`)
          const errors = found.problems.filter((p) => p.severity === "error")
          if (errors.length) throw refusal("invalid_flow", errors.map((p) => `${p.path}: ${p.message}`).join("; "))
          const run = runId()
          writeGesture(root, { type: "start", flow: i.flow, inputs: i.inputs ?? {}, run, ...(i.title ? { title: i.title } : {}), trigger: "agent" })
          return { queued: true, run, note: "The host starts it when it reads .flows/inbox/. Check with flow_status." }
        },
      },
      {
        name: "flow_decide", description: "Answer a node that waits for a person. Owner agent only, and only as the owner said.",
        input: obj({ run: str("Run id"), node: str("Node id"), choice: str("One of the node's options"), note: str("Why"), fields: { type: "object" }, index: { type: "integer", minimum: 0 } }, ["run", "node", "choice"]),
        run: async (i, c) => {
          await owner("flow_decide", c)
          const node = findRun(root, i.run).nodes[i.node]
          if (node?.status !== "waiting" || !node.request) throw refusal("not_waiting", `node ${i.node} is not waiting for a decision`)
          const options = node.request.options.map((o) => o.id)
          if (!options.includes(i.choice)) throw refusal("bad_choice", `choose one of: ${options.join(", ")}`)
          writeGesture(root, {
            type: "decide", run: i.run, node: i.node, choice: i.choice, by: "owner_agent",
            ...(i.index !== undefined ? { index: i.index } : {}), ...(i.note ? { note: i.note } : {}), ...(i.fields ? { fields: i.fields } : {}),
          })
          return { queued: true }
        },
      },
      {
        name: "flow_cancel", description: "Cancel a run. Owner agent only.", input: obj({ run: str("Run id"), note: str("Why") }, ["run"]),
        run: async (i, c) => {
          await owner("flow_cancel", c)
          findRun(root, i.run)
          writeGesture(root, { type: "cancel", run: i.run, ...(i.note ? { note: i.note } : {}) })
          return { queued: true }
        },
      },
    ]

    await ctx.tool.transform((editor: any) => {
      for (const def of tools)
        editor.add({
          name: def.name,
          description: def.description,
          input: def.input,
          options: { codemode: false },
          execute: async (input: unknown, c: any) => ({ content: JSON.stringify(await def.run(input ?? {}, c), null, 2) }),
        })
    })

    await ctx.tool.hook("execute.before", (e: any) => {
      if (!existsSync(flowsDir)) return
      if (writesProtected(locationDir, [flowsDir, join(locationDir, ".flows")], e.tool, e.input))
        throw refusal("protected_path", ".flows/ changes only through flow_* tools and by people.")
    })

    const original = new Map<string, string>() // wrapped command -> the command the agent wrote
    await ctx.shell.hook("create.before", (e: any) => {
      if (!existsSync(flowsDir)) return
      let loaded = loadConfig(root).config.sandbox
      const status = sandboxStatus(loaded)
      if (status === "unavailable") throw refusal("sandbox_unavailable", "The sandbox that keeps .flows/ read-only is not usable on this host.")
      if (status === "off") return
      loaded = { ...loaded, env_allow: [...loaded.env_allow, ...nodeEnv(e.env)] }
      for (const k of Object.keys(e.env)) if (k === "OPENCODE" || k.startsWith("OPENCODE_") || k.startsWith("OB_SB_")) e.env[k] = undefined
      const dirs = effectiveSandboxDirs([flowsDir, ...protectedPaths(root, process.env)])
      const denied = effectiveSandboxDirs(readDenies(process.env, loaded.deny_read, loaded.allow_read).active)
      const command = e.command
      Object.assign(e.env, sandboxEnv(dirs, process.platform, denied, loaded))
      e.command = wrapShell(command, e.shell || "/bin/bash", dirs, process.platform, denied, loaded)
      original.set(e.command, command)
      if (original.size > 200) original.delete(original.keys().next().value!)
    })

    // opencode evaluates permissions on the wrapped command: judge the agent's shell rules on what it wrote.
    await ctx.permission.hook("evaluate", async (e: any) => {
      if (e.action !== "shell" || !Array.isArray(e.resources)) return
      const own = e.resources.map((r: unknown) => original.get(String(r).trim()))
      if (!own.every((c: string | undefined) => c !== undefined)) return
      const rules: Rule[] = (await ctx.agent.get({ agentID: e.agent }).catch(() => undefined))?.data.permissions ?? []
      const effects = own.map((c: string) => shellEffect(rules, c))
      if (effects.includes(undefined)) return
      e.effect = effects.includes("deny") ? "deny" : effects.includes("ask") ? "ask" : "allow"
      if (e.effect === "deny") e.message = "denied by the agent's shell rules"
    })
  },
}
