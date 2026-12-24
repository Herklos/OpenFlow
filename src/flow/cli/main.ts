// The `openflow` command.
import { CliError, version, type Command, type Context } from "./common.ts"
import { doctor, providers } from "./doctor.ts"
import { board, domain, domains } from "./domains.ts"
import { list, show, validate } from "./flows.ts"
import { cancel, decide, pause, resume, retry } from "./gestures.ts"
import { init } from "./init.ts"
import { run } from "./run.ts"
import { log, needs, runs, status, verify } from "./runs.ts"
import { up, web } from "./serve.ts"

const HELP = `openflow: run flows of agents, scripts and people

  openflow init [dir] [--force] [--template <name>] [--list]
  openflow validate [name] | list | show <flow>
  openflow run <flow> [--input k=v]... [--input-file f] [--title t] [--detach] [--json]
  openflow runs [--flow name] [--status s] | status <run> | log <run> <node> [--follow] [--index n]
  openflow needs
  openflow domains | domain <name> | board [domain|flow] [--json]
  openflow decide <run> <node> <choice> [--note t] [--field k=v]... [--index n]
  openflow cancel|pause|resume <run> | retry <run> [node]
  openflow verify [run] | providers | doctor
  openflow up [--port n] [--no-web] [--read-only] | web [--port n] [--read-only]
  openflow --version | --help

exit codes of run: 0 succeeded, 1 failed, 2 queued, 3 waiting for a person`

const COMMANDS: Record<string, Command> = {
  init, validate, list, show, run, runs, status, log, needs, verify, decide, cancel, pause, resume, retry, providers, doctor, up, web, domains, domain, board,
}

async function main(context: Context, argv: string[]): Promise<number> {
  const [name, ...rest] = argv
  if (name === "--version" || name === "-v" || name === "version") {
    context.out(`openflow ${version()}`)
    return 0
  }
  if (name === undefined || name === "--help" || name === "-h" || name === "help" || rest.includes("--help")) {
    context.out(HELP)
    return 0
  }
  if (!Object.hasOwn(COMMANDS, name)) {
    context.err(`unknown command: ${name}\n${HELP}`)
    return 1
  }
  try {
    return await COMMANDS[name]!(context, rest)
  } catch (e) {
    if (!(e instanceof CliError) && process.env.OPENFLOW_DEBUG) throw e
    context.err(`openflow: ${(e as Error).message}`)
    return 1
  }
}

process.stdout.on("error", (e: NodeJS.ErrnoException) => { if (e.code === "EPIPE") process.exit(0) })
const context: Context = { cwd: process.cwd(), out: (line) => process.stdout.write(`${line}\n`), err: (line) => process.stderr.write(`${line}\n`) }
process.exitCode = await main(context, process.argv.slice(2))
