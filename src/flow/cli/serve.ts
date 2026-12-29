// `up`: the host and the web page. `web`: the page alone.
import { loadConfig, loadFlows } from "../def/index.ts"
import { HostRunning, startHost, type Host } from "../host/index.ts"
import { uncovered } from "../limits/cover.ts"
import { hookFlows } from "../host/triggers/webhook.ts"
import { keepDoor } from "../phone/keep.ts"
import { startFlowWeb } from "../web/server.ts"
import { CliError, parse, projectConfig, projectRoot, USAGE, version, whole, type Command, type Context } from "./common.ts"

// A closed terminal window too: the address of the phones must not outlive us.
const ENDS = ["SIGINT", "SIGTERM", "SIGHUP"] as const

const stopped = () => new Promise<void>((resolve) => {
  const done = () => {
    for (const name of ENDS) process.off(name, done)
    resolve()
  }
  for (const name of ENDS) process.on(name, done)
})

async function serve(context: Context, argv: string[], name: "up" | "web"): Promise<number> {
  const spec = { port: "string" as const, "read-only": "boolean" as const, ...(name === "up" ? { "no-web": "boolean" as const } : {}) }
  const args = parse(argv, spec, 0, 0, USAGE[name])
  const root = projectRoot(context.cwd)
  const port = whole(args.text("port"), "--port") ?? projectConfig(root).web.port
  const signal = stopped()
  let host: Host | undefined
  let door: Awaited<ReturnType<typeof keepDoor>> | undefined
  if (name === "up") {
    try { host = await startHost({ root, log: context.out, first: async () => { if (!args.flag("read-only")) door = await keepDoor(root, context.out) } }) } catch (e) {
      await door?.close()
      throw e instanceof HostRunning ? new CliError(e.message) : e
    }
    const { config } = loadConfig(root)
    for (const warning of uncovered(root, config, loadFlows(root, config))) context.err(`warning: ${warning}`)
  }
  let web: Awaited<ReturnType<typeof startFlowWeb>> | undefined
  try {
    if (!args.flag("no-web")) {
      web = await startFlowWeb({ root, port, write: !args.flag("read-only"), version: version(), log: context.out })
      context.out(web.url)
    }
    for (const flow of hookFlows(root)) {
      if (!web) context.out(`hook ${flow}: not reachable with --no-web`)
      else context.out(`hook ${flow}: POST http://127.0.0.1:${web.port}/hook/${flow}${port ? "" : "   (set web.port in config.yaml to keep this address)"}`)
    }
    context.out(`${name === "up" ? "host" : "page"} running, Ctrl+C stops it`)
    // A page alone or a host alone must keep the process up until the signal.
    const keep = setInterval(() => {}, 60_000)
    await signal
    clearInterval(keep)
    return 0
  } finally {
    await door?.close()
    await web?.close()
    await host?.close()
  }
}

export const up: Command = (context, argv) => serve(context, argv, "up")
export const web: Command = (context, argv) => serve(context, argv, "web")
