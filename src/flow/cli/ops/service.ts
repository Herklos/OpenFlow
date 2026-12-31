// `service install|status|remove`, and `service run`, which is what the installed service starts.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { hostStatus } from "../../host/index.ts"
import { pageAddress, rotatingLog } from "../../ops/service-log.ts"
import { serviceFor, serviceLog, type Service } from "../../ops/service.ts"
import { CliError, commandPath, parse, projectRoot, USAGE, type Command, type Context } from "../common.ts"
import { confirm } from "../packs/show.ts"
import { up } from "../serve.ts"

const shown = (command: string[]) => command.map((part) => (/^[\w@%+=:,./-]+$/.test(part) ? part : `'${part}'`)).join(" ")

const call = ([file, ...args]: string[]) => {
  const done = spawnSync(file!, args, { encoding: "utf8", timeout: 30_000 })
  const said = done.error ? `${file} could not be run (${(done.error as NodeJS.ErrnoException).code})` : `${done.stdout}${done.stderr}`.trim()
  return { ok: done.status === 0, said }
}

const of = (root: string, envFile?: string): Service => serviceFor({
  platform: process.platform, root, node: process.execPath, bin: commandPath(),
  home: homedir(), env: process.env, uid: process.getuid?.() ?? 0, envFile,
})

async function install(context: Context, root: string, service: Service, yes: boolean): Promise<number> {
  const newEnv = !existsSync(service.envFile)
  context.out(`${service.file}${existsSync(service.file) ? " (replaces the one there)" : ""}:\n\n${service.text}`)
  context.out(newEnv
    ? `${service.envFile} (new, private to you) with:\n\n${service.envText}`
    : `${service.envFile} is there and stays as it is`)
  context.out(`then: ${service.install.map(shown).join("; ")}`)
  if (!(await confirm(context, "Install the service?", yes))) return 1
  if (newEnv) {
    mkdirSync(dirname(service.envFile), { recursive: true })
    writeFileSync(service.envFile, service.envText, { flag: "wx", mode: 0o600 })
  }
  mkdirSync(dirname(service.file), { recursive: true })
  mkdirSync(dirname(service.log), { recursive: true })
  writeFileSync(service.file, service.text)
  context.out(`wrote ${service.file}`)
  const failed = service.install.map((command) => ({ command, ...call(command) }))
    // There is nothing to take out before the first install.
    .filter((done) => !done.ok && !done.command.includes("bootout"))
  if (failed.length) {
    context.err(`openflow: the service is written but not started: ${failed[0]!.said}\nwhen that is solved, run: ${service.install.map(shown).join("; ")}`)
    return 1
  }
  context.out(`started. Log: ${service.log}; openflow service status shows how it does`)
  context.out(`keys and other settings the flows need go into ${service.envFile} (NAME=value lines), then install again to restart`)
  if (service.platform === "darwin") context.out("a LaunchAgent does not get your shell's PATH or API keys: only what that file sets. It runs while you are logged in")
  else if (service.linger && call(service.linger.ask).said !== "yes") {
    const set = shown(service.linger.set)
    // It is a setting of the whole account, so `--yes` to the service does not cover it.
    if (yes || !(await confirm(context, `It stops when you log out and does not start before you log in. Let it stay? This runs: ${set}`, false))) context.out(`it stops when you log out, unless you allow it to stay: ${set}`)
    else {
      const done = call(service.linger.set)
      context.out(done.ok ? "it stays when you log out, and starts with the computer" : `that did not work: ${done.said}`)
    }
  }
  const host = hostStatus(root)
  if (host.running) context.out(`note: a host already runs (pid ${host.pid}). If it is an "openflow up" of yours, stop it: the service takes over within a minute`)
  return 0
}

function status(context: Context, root: string, service: Service): number {
  if (!existsSync(service.file)) {
    context.out("no service installed for this project: openflow service install")
    return 1
  }
  const done = call(service.status)
  const running = service.platform === "linux" ? done.said.split("\n")[0] : done.ok ? (/state = (\w+)/.exec(done.said)?.[1] ?? "loaded") : "not loaded"
  context.out(`service  ${service.file}`)
  context.out(`state    ${running}`)
  const host = hostStatus(root)
  context.out(`host     ${host.running ? `running, pid ${host.pid}` : "not running"}`)
  context.out(`log      ${service.log}`)
  const address = host.running && pageAddress(service.log)
  if (address) context.out(`page     ${address}`)
  if (!host.running && existsSync(service.log)) for (const line of readFileSync(service.log, "utf8").trim().split("\n").slice(-5)) context.out(`  ${line}`)
  return host.running && done.ok ? 0 : 1
}

function remove(context: Context, service: Service): number {
  if (!existsSync(service.file)) {
    context.out("no service installed for this project")
    return 0
  }
  const [stop, ...after] = service.remove
  const stopped = call(stop!)
  if (!stopped.ok) context.err(`warning: ${shown(stop!)}: ${stopped.said}`)
  rmSync(service.file, { force: true })
  // `daemon-reload` only counts once the file is gone.
  after.forEach(call)
  context.out(`removed ${service.file}. ${service.envFile} and the log stay`)
  return 0
}

export const service: Command = async (context, argv) => {
  const args = parse(argv, { yes: "boolean", "env-file": "string" }, 1, 1, USAGE.service)
  const root = projectRoot(context.cwd)
  const [action] = args.args
  if (action === "run") {
    const log = rotatingLog(serviceLog(root))
    try { return await up({ cwd: root, out: log, err: log }, []) } catch (e) {
      log(`openflow: ${(e as Error).message}`)
      throw e
    }
  }
  if (action !== "install" && action !== "status" && action !== "remove") throw new CliError(`usage: openflow ${USAGE.service}`)
  const envFile = args.text("env-file")
  const found = of(root, envFile === undefined ? undefined : resolve(context.cwd, envFile))
  if (action === "install") return install(context, root, found, args.flag("yes"))
  return action === "status" ? status(context, root, found) : remove(context, found)
}
