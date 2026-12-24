// `providers` and `doctor`.
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { gitBin } from "../../root.ts"
import { sandboxStatus } from "../../sandbox.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import { hostStatus } from "../host/index.ts"
import { rejectedDir } from "../host/inbox.ts"
import { createProviders } from "../providers/index.ts"
import { verifyRun } from "../run/index.ts"
import { runIds } from "../run/read.ts"
import type { FlowsConfig } from "../types.ts"
import { oneLine, parse, projectConfig, projectRoot, version, type Command } from "./common.ts"
import { commitWarnings, problemsOf } from "./flows.ts"
import { INSTALL } from "./init.ts"
import { spawnSync } from "node:child_process"

async function checks(root: string, config: FlowsConfig): Promise<{ name: string; type: string; model?: string; problems: string[] }[]> {
  const providers = createProviders(config, { root })
  try {
    return await Promise.all([...providers].map(async ([name, provider]) => {
      let problems: string[]
      try { problems = (await provider.check?.()) ?? [] } catch (e) { problems = [(e as Error).message] }
      return { name, type: config.providers[name]!.type, model: config.providers[name]!.model, problems }
    }))
  } finally {
    await Promise.allSettled([...providers.values()].map((p) => p.close?.()))
  }
}

export const providers: Command = async (context, argv) => {
  parse(argv, {}, 0, 0, "providers")
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const found = await checks(root, config)
  for (const p of found) {
    context.out(`${p.name.padEnd(16)} ${p.type.padEnd(9)} ${p.model ?? ""}${p.name === config.default_provider ? "  (default)" : ""}${p.problems.length ? "" : "  ok"}`)
    for (const problem of p.problems) context.out(`  ${oneLine(problem, 500)}`)
  }
  return found.some((p) => p.problems.length) ? 1 : 0
}

export const doctor: Command = async (context, argv) => {
  parse(argv, {}, 0, 0, "doctor")
  const root = projectRoot(context.cwd)
  let failed = false
  const row = (level: "ok" | "warn" | "fail", name: string, detail: string) => {
    failed ||= level === "fail"
    context.out(`${level.padEnd(4)}  ${name.padEnd(10)} ${detail}`)
  }
  row("ok", "version", `openflow ${version()}, node ${process.versions.node}`)
  const git = spawnSync(gitBin(), ["rev-parse", "--git-dir"], { cwd: root })
  row(git.status === 0 ? "ok" : "warn", "git", git.status === 0 ? "repository" : "not a git repository: worktree nodes will fail")
  const { config, problems } = loadConfig(root)
  for (const p of problems) row(p.severity === "error" ? "fail" : "warn", "config", `${p.path} ${p.message}`)
  if (!problems.length) row("ok", "config", ".flows/config.yaml")
  const flows = loadFlows(root, config)
  for (const flow of flows) for (const p of [...problemsOf(flow), ...commitWarnings(root, flows, flow)]) row(p.severity === "error" ? "fail" : "warn", "flow", `${flow.name}: ${p.path} ${p.message}`)
  row("ok", "flows", `${flows.length} found`)
  if (!problems.some((p) => p.severity === "error")) {
    for (const p of await checks(root, config)) {
      for (const problem of p.problems) row("fail", "provider", `${p.name}: ${oneLine(problem, 500)}`)
      if (!p.problems.length) row("ok", "provider", p.name)
    }
  }
  const sandbox = sandboxStatus(config.sandbox)
  row(sandbox === "on" ? "ok" : "warn", "sandbox", sandbox === "unavailable" ? "unavailable: script nodes with sandbox: true fail" : sandbox)
  const host = hostStatus(root)
  row("ok", "host", host.running ? `running, pid ${host.pid}` : "not running")
  if (existsSync(join(root, INSTALL))) {
    const files = (JSON.parse(readFileSync(join(root, INSTALL), "utf8")) as { files: Record<string, string> }).files
    for (const [path, hash] of Object.entries(files)) {
      if (!existsSync(join(root, path))) row("warn", "install", `${path} is missing`)
      else if (createHash("sha256").update(readFileSync(join(root, path))).digest("hex") !== hash) row("warn", "install", `${path} was edited`)
    }
  }
  const rejected = existsSync(rejectedDir(root)) ? readdirSync(rejectedDir(root)).filter((n) => n.endsWith(".json")).length : 0
  if (rejected) row("warn", "inbox", `${rejected} rejected files in .flows/inbox/rejected/`)
  const broken = runIds(root).filter((id) => !verifyRun(root, id).ok)
  row(broken.length ? "fail" : "ok", "journals", broken.length ? `broken: ${broken.join(" ")}` : "chains verify")
  return failed ? 1 : 0
}
