// The `openflow` command.
import { calendar } from "../calendar/cli.ts"
import { didYouMean } from "../def/check.ts"
import { call } from "./connect/call.ts"
import { poll } from "./connect/poll.ts"
import { connections } from "./connect/connections.ts"
import { files } from "./artifacts/files.ts"
import { evaluate } from "./evals/evals.ts"
import { CliError, USAGE, version, type Command, type Context } from "./common.ts"
import { doctor } from "./doctor.ts"
import { board, domain, domains } from "./domains.ts"
import { create, list, show, validate } from "./flows.ts"
import { cancel, decide, pause, resume, retry } from "./gestures.ts"
import { init } from "./init.ts"
import { add } from "./packs/add.ts"
import { packs } from "./packs/manage.ts"
import { mcp } from "./mcp/mcp.ts"
import { kinds, records, search } from "./records/read.ts"
import { record } from "./records/record.ts"
import { rules } from "./ops/rules.ts"
import { digest } from "./ops/digest.ts"
import { people } from "../people/cli.ts"
import { phone } from "./ops/phone.ts"
import { service } from "./ops/service.ts"
import { backup, repair, restore } from "./ops/backup.ts"
import { flowHelp, run } from "./run.ts"
import { limits } from "./providers/limits.ts"
import { models } from "./providers/models.ts"
import { providers } from "./providers/providers.ts"
import { log, needs, runs, status, verify } from "./runs.ts"
import { up, web } from "./serve.ts"
import { say, talk } from "../talk/cli.ts"
import { roles } from "../roles/cli.ts"
import { schema } from "../schema/cli.ts"
import { stats } from "./stats.ts"
import { test } from "./test.ts"

type Entry = { run: Command; usage: string; summary: string }

const COMMANDS: Record<string, Entry> = {
  init: { run: init, usage: USAGE.init, summary: "Set a project up: templates and plugin, keeping edited files." },
  add: { run: add, usage: USAGE.add, summary: "Install a pack, after showing what it writes and needs." },
  packs: { run: packs, usage: USAGE.packs, summary: "The built-in and installed packs; update or remove one." },
  new: { run: create, usage: USAGE.new, summary: "Write a commented flow, a copy of one, or a record kind (--kind)." },
  validate: { run: validate, usage: USAGE.validate, summary: "Check flows; problems are printed as file:line:column." },
  schema: { run: schema, usage: USAGE.schema, summary: "The JSON Schema of a flow file, for editors that complete keys and underline mistakes." },
  list: { run: list, usage: USAGE.list, summary: "The flows, their required inputs, triggers and last run." },
  show: { run: show, usage: USAGE.show, summary: "The nodes and edges of a flow, or a Mermaid graph; with a run and a node, the files of its question." },
  test: { run: test, usage: USAGE.test, summary: "Run the test cases of the flows, with no model." },
  eval: { run: evaluate, usage: USAGE.eval, summary: "Is a new prompt or model as good? Evaluations: run, add, compare." },
  run: { run, usage: USAGE.run, summary: "Start a run and follow it to its end or to a question." },
  roles: { run: roles, usage: USAGE.roles, summary: "The roles agents can take, and the flows that use them." },
  runs: { run: runs, usage: USAGE.runs, summary: "The runs, newest first." },
  status: { run: status, usage: USAGE.status, summary: "One run: its nodes, what they cost and what can be done; with no run, how the project stands." },
  log: { run: log, usage: USAGE.log, summary: "The log, prompt or output of a node." },
  files: { run: files, usage: USAGE.files, summary: "The files a run kept, and a copy of them." },
  needs: { run: needs, usage: USAGE.needs, summary: "What waits for a person." },
  decide: { run: decide, usage: USAGE.decide, summary: "Answer a question and, with no host, carry the run on." },
  talk: { run: talk, usage: USAGE.talk, summary: "Hold the conversation of a chat node in the terminal." },
  say: { run: say, usage: USAGE.say, summary: "Send one message in a conversation and read the reply." },
  cancel: { run: cancel, usage: USAGE.cancel, summary: "Cancel a run." },
  pause: { run: pause, usage: USAGE.pause, summary: "Start no further node of a run." },
  resume: { run: resume, usage: USAGE.resume, summary: "Go on with a paused run." },
  retry: { run: retry, usage: USAGE.retry, summary: "Restart an ended run from the failed node, or the one named." },
  kinds: { run: kinds, usage: USAGE.kinds, summary: "The kinds of records in .flows/kinds/." },
  records: { run: records, usage: USAGE.records, summary: "The records, or those of one kind; `records check` finds what is wrong." },
  record: { run: record, usage: USAGE.record, summary: "Show one record, or add, change, delete or note one." },
  search: { run: search, usage: USAGE.search, summary: "Records and runs that have the words; --in searches a knowledge source." },
  domains: { run: domains, usage: USAGE.domains, summary: "The groups of flows in .flows/domains/." },
  domain: { run: domain, usage: USAGE.domain, summary: "One domain: its screens and flows." },
  board: { run: board, usage: USAGE.board, summary: "The runs of a domain or a flow, in columns." },
  stats: { run: stats, usage: USAGE.stats, summary: "Success, duration, waiting time and cost, by flow, node and model." },
  verify: { run: verify, usage: USAGE.verify, summary: "Check the hash chain of the journals." },
  providers: { run: providers, usage: USAGE.providers, summary: "The model providers, their sign-in and the next step." },
  models: { run: models, usage: USAGE.models, summary: "The models opencode offers, with price and context size." },
  limits: { run: limits, usage: USAGE.limits, summary: "Daily spending caps: what is set, spent and left." },
  connections: { run: connections, usage: USAGE.connections, summary: "The outside services, what they still need, and their tools." },
  call: { run: call, usage: USAGE.call, summary: "Try one tool of an MCP connection; --write for one that may write." },
  poll: { run: poll, usage: USAGE.poll, summary: "What a poll trigger would start now; it starts nothing." },
  mcp: { run: mcp, usage: USAGE.mcp, summary: "The tools of a running step over stdio; OpenFlow sets what it needs." },
  rules: { run: rules, usage: USAGE.rules, summary: "Rules that answer questions: list, try them, see what they answered." },
  digest: { run: digest, usage: USAGE.digest, summary: "What waits, failed and was spent, as the morning digest says it." },
  people: { run: people, usage: USAGE.people, summary: "Who answers questions, and the keys they sign in with." },
  phone: { run: phone, usage: USAGE.phone, summary: "Answer questions from your phone, over your private network." },
  service: { run: service, usage: USAGE.service, summary: "Keep openflow up running: a systemd unit or a LaunchAgent." },
  backup: { run: backup, usage: USAGE.backup, summary: "Save .flows/ to one file, without secrets and caches." },
  restore: { run: restore, usage: USAGE.restore, summary: "Put a backup into a project; --force to write over runs, records and flows." },
  repair: { run: repair, usage: USAGE.repair, summary: "Cut a damaged journal at its last good event, keeping the rest." },
  doctor: { run: doctor, usage: USAGE.doctor, summary: "Check the project and the machine." },
  up: { run: up, usage: USAGE.up, summary: "Run the host and the web page." },
  web: { run: web, usage: USAGE.web, summary: "Serve the web page alone." },
  calendar: { run: calendar, usage: USAGE.calendar, summary: "An address that gives a domain's record dates to a calendar program." },
}

/** By what a person wants to do, the most used first. */
const GROUPS: [string, string[]][] = [
  ["start", ["init", "up", "doctor", "web"]],
  ["write", ["new", "validate", "schema", "test", "eval", "list", "show", "roles"]],
  ["run", ["run", "cancel", "pause", "resume", "retry"]],
  ["answer", ["needs", "decide", "talk", "say", "people", "phone", "rules", "digest"]],
  ["look", ["status", "log", "runs", "files", "stats", "domains", "domain", "board", "verify"]],
  ["records", ["records", "record", "search", "kinds", "calendar"]],
  ["money and models", ["limits", "providers", "models", "connections", "call", "poll", "mcp"]],
  ["packs", ["add", "packs"]],
  ["keep it running", ["service", "backup", "restore", "repair"]],
]

const help = () => [
  "openflow: run flows of agents, scripts and people",
  ...GROUPS.flatMap(([title, names]) => ["", `${title}:`, ...names.map((name) => `  ${name.padEnd(12)} ${COMMANDS[name]!.summary}`)]),
  "",
  "openflow <command> --help gives its arguments; openflow --version the version.",
  "A run is named by its id, a unique start or end of it, or `last`.",
  "exit codes of run (and of decide, resume, retry with no host): 0 succeeded, 1 failed, 2 queued, 3 waiting",
].join("\n")

const helpOf = (name: string) => `usage: openflow ${COMMANDS[name]!.usage}\n${COMMANDS[name]!.summary}`

async function main(context: Context, argv: string[]): Promise<number> {
  const [name, ...rest] = argv
  if (name === "--version" || name === "-v" || name === "version") {
    context.out(`openflow ${version()}`)
    return 0
  }
  if (name === undefined || name === "--help" || name === "-h" || name === "help") {
    context.out(rest[0] && Object.hasOwn(COMMANDS, rest[0]) ? helpOf(rest[0]) : help())
    return 0
  }
  if (!Object.hasOwn(COMMANDS, name)) {
    context.err(`unknown command: ${name}${didYouMean(name, Object.keys(COMMANDS))}\nopenflow --help lists the commands`)
    return 1
  }
  if (rest.includes("--help") || rest.includes("-h")) {
    if (name === "run" && flowHelp(context, rest)) return 0
    context.out(helpOf(name))
    return 0
  }
  try {
    return await COMMANDS[name]!.run(context, rest)
  } catch (e) {
    if (!(e instanceof CliError) && process.env.OPENFLOW_DEBUG) throw e
    const { message } = e as Error
    context.err(`openflow: ${message}${message.startsWith("events log corrupt") ? ". openflow verify names the damaged run, openflow repair <run> cuts it at the last good event" : ""}`)
    return 1
  }
}

process.stdout.on("error", (e: NodeJS.ErrnoException) => { if (e.code === "EPIPE" && !process.emit("SIGTERM")) process.exit(0) })
const context: Context = { cwd: process.cwd(), out: (line) => process.stdout.write(`${line}\n`), err: (line) => process.stderr.write(`${line}\n`) }
// Scripts that check flows call the CLI that runs them: node "$OPENFLOW_CLI" validate.
process.env.OPENFLOW_CLI = process.argv[1]
process.exitCode = await main(context, process.argv.slice(2))
