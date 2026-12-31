// `doctor`.
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { gitBin } from "../../root.ts"
import { SECRETS_FILE, secretsPath, secretStates } from "../connect/secrets.ts"
import { connectionList } from "../connect/status.ts"
import { sandboxStatus } from "../../sandbox.ts"
import { converterReport } from "../files/convert/programs.ts"
import { unusableModels } from "../catalog/check.ts"
import { uncovered } from "../limits/cover.ts"
import { refreshCatalog } from "../limits/refresh.ts"
import { commitWarnings, problemsOf } from "../def/auto/warnings.ts"
import type { FlowDef } from "../types.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import { hostStatus } from "../host/index.ts"
import { rejectedDir } from "../host/inbox.ts"
import { repositoryPath, repositoryProblem } from "../run/exec/worktree.ts"
import { sandboxAdvice } from "../run/exec/script.ts"
import { verifyRun } from "../run/index.ts"
import { runIds } from "../run/read.ts"
import { commandPath, formatProblem, oneLine, parse, projectRoot, USAGE, version, type Command } from "./common.ts"
import { INSTALL } from "./init.ts"
import { list } from "../run/suspend/index.ts"
import { ruleProblems } from "../rules/check.ts"
import { RULES_FILE } from "../rules/load.ts"
import { serviceFor } from "../ops/service.ts"
import { homedir } from "node:os"
import { checks } from "./providers/providers.ts"
import { suspendedNote } from "./providers/suspended.ts"
import { spawnSync } from "node:child_process"

/** It has something to do at a time, or when something happens, with nobody there. */
const actsAlone = (def: FlowDef) => def.triggers.length > 0 || def.nodes.some((node) => node.type === "human" && node.on_due !== undefined)

export const doctor: Command = async (context, argv) => {
  const json = parse(argv, { json: "boolean" }, 0, 0, USAGE.doctor).flag("json")
  const root = projectRoot(context.cwd)
  let failed = false
  const checked: { level: string; name: string; detail: string }[] = []
  const row = (level: "ok" | "warn" | "fail", name: string, detail: string) => {
    failed ||= level === "fail"
    if (json) checked.push({ level, name, detail })
    else context.out(`${level.padEnd(4)}  ${name.padEnd(10)} ${detail}`)
  }
  row("ok", "version", `openflow ${version()}, node ${process.versions.node}`)
  const git = spawnSync(gitBin(), ["rev-parse", "--git-dir"], { cwd: root })
  row(git.status === 0 ? "ok" : "warn", "git", git.status === 0 ? "repository" : "not a git repository: worktree nodes will fail")
  const { config, problems } = loadConfig(root)
  for (const p of problems) row(p.severity === "error" ? "fail" : "warn", "config", formatProblem(".flows/config.yaml", p))
  const unusable = unusableModels(config)
  for (const p of unusable) row("warn", "models", `${p.path}: ${p.message}`)
  if (!problems.length) row("ok", "config", ".flows/config.yaml")
  const flows = loadFlows(root, config)
  await refreshCatalog(root, config, flows, 60_000)
  for (const flow of flows) for (const p of [...problemsOf(root, flow), ...commitWarnings(root, flows, flow)]) row(p.severity === "error" ? "fail" : "warn", "flow", formatProblem(flow.file, p))
  row("ok", "flows", `${flows.length} found`)
  for (const p of ruleProblems(root, flows)) row(p.severity === "error" ? "fail" : "warn", "rules", formatProblem(RULES_FILE, p))
  if (!problems.some((p) => p.severity === "error")) {
    // A provider that no agent node names does not stop a run.
    const used = new Set(flows.flatMap((f) => (f.def?.nodes ?? []).flatMap((n) => (n.type === "agent" || n.type === "chat" ? [n.provider] : []))))
    for (const p of await checks(root, config)) {
      const unused = used.has(p.name) ? "" : " (no flow uses it)"
      for (const problem of p.problems) row(unused ? "warn" : "fail", "provider", `${p.name}: ${oneLine(problem, 500)}${unused}`)
      if (!p.problems.length) row("ok", "provider", p.name)
    }
  }
  for (const s of list(root)) row("warn", "provider", `${s.provider} is ${suspendedNote(s)}; openflow providers resume ${s.provider}`)
  for (const warning of uncovered(root, config, flows)) row("warn", "limits", warning)
  for (const secret of secretStates(root, config)) {
    if ("problem" in secret) row("warn", "secrets", `"${secret.name}" ${secret.problem}`)
  }
  for (const [name, { path }] of Object.entries(config.repositories ?? {})) {
    const problem = repositoryProblem(repositoryPath(root, path))
    row(problem ? "warn" : "ok", "repository", problem ? `"${name}": ${problem}` : name)
  }
  for (const line of converterReport(config)) row(line.level, "documents", line.detail)
  for (const item of connectionList(root, config)) if (item.note) row("warn", "connection", `${item.name}: ${item.note}`)
  const held = existsSync(secretsPath(root)) ? statSync(secretsPath(root)).mode & 0o077 : 0
  if (held) row("warn", "secrets", `${SECRETS_FILE} can be read by others: chmod 600 ${SECRETS_FILE}`)
  const sandbox = sandboxStatus(config.sandbox)
  row(sandbox === "on" ? "ok" : "warn", "sandbox", sandbox === "unavailable" ? `unavailable: script nodes with sandbox: true fail; ${sandboxAdvice()}` : sandbox)
  const host = hostStatus(root)
  row("ok", "host", host.running ? `running, pid ${host.pid}` : "not running")
  // Only linux and macOS have a service to install.
  if (process.platform === "linux" || process.platform === "darwin") {
    const service = serviceFor({ platform: process.platform, root, node: process.execPath, bin: commandPath(), home: homedir(), env: process.env, uid: process.getuid?.() ?? 0 })
    const alone = flows.filter((flow) => flow.def && actsAlone(flow.def)).map((flow) => flow.name)
    const named = `${alone.slice(0, 3).join(", ")}${alone.length > 3 ? ` and ${alone.length - 3} more` : ""}`
    if (existsSync(service.file)) row("ok", "service", `installed: ${service.file}`)
    else row(alone.length ? "warn" : "ok", "service", `not installed: ${alone.length ? `after a restart of the computer nothing starts ${named} until you run openflow up` : "schedules and due dates need a running host"} (openflow service install)`)
  }
  if (existsSync(join(root, INSTALL))) {
    const { files, version: by } = JSON.parse(readFileSync(join(root, INSTALL), "utf8")) as { files: Record<string, string>; version?: string }
    if (by !== undefined && by !== version()) row("warn", "install", `set up by openflow ${by}, this is ${version()}: openflow init brings the new files and keeps the ones you edited`)
    for (const [path, hash] of Object.entries(files)) {
      if (!existsSync(join(root, path))) row("warn", "install", `${path} is missing: openflow init puts it back`)
      else if (createHash("sha256").update(readFileSync(join(root, path))).digest("hex") !== hash) row("warn", "install", `${path} was edited`)
    }
  }
  const rejected = existsSync(rejectedDir(root)) ? readdirSync(rejectedDir(root)).filter((n) => n.endsWith(".json")).length : 0
  if (rejected) row("warn", "inbox", `${rejected} rejected files in .flows/inbox/rejected/`)
  const broken = runIds(root).filter((id) => !verifyRun(root, id).ok)
  row(broken.length ? "fail" : "ok", "journals", broken.length ? `broken: ${broken.join(" ")}` : "chains verify")
  if (json) context.out(JSON.stringify({ ok: !failed, checks: checked }, null, 2))
  return failed ? 1 : 0
}
