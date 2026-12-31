// The process that runs flows. It holds .flows/.lock, applies the inbox, fires triggers, sends notifications and prunes old runs.
import { mkdirSync, readdirSync, statSync, watch, type FSWatcher } from "node:fs"
import { join } from "node:path"
import { acquireLock, LockHeld, readLock, type Lock } from "../../lock.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import { hostedEvals } from "../evals/hosted.ts"
import { createDigests } from "../ops/digest-send.ts"
import { anyCap, readCaps } from "../limits/caps.ts"
import { refreshCatalog } from "../limits/refresh.ts"
import { createProviders, skillText } from "../providers/index.ts"
import { stopLeftovers } from "../providers/leftover.ts"
import { answerer } from "../rules/judge.ts"
import { Engine, type Applied } from "../run/index.ts"
import type { AgentProvider, FlowsConfig, Gesture, Json, LoadedFlow } from "../types.ts"
import { drainInbox, inboxDir, pruneInbox } from "./inbox.ts"
import { createAlive, lastRestart } from "../down/alive.ts"
import { createAwake } from "../down/awake.ts"
import { damagedRuns, lostStates } from "../down/broken.ts"
import { createNotifier } from "./notify.ts"
import { createPoller } from "./poll/poller.ts"
import { createRecordWatch } from "./triggers/record.ts"
import { createOccurrences } from "./triggers/occurrence.ts"
import { keepRefused } from "./triggers/refused.ts"
import { pruneRuns } from "./prune.ts"
import { Triggers } from "./triggers.ts"
import { createWatch } from "./watch.ts"

export { gestureResult, sendGesture } from "./inbox.ts"

const POLL_MS = 1000
const CATALOG_AGE_MS = 6 * 3_600_000
const PRUNE_MS = 60 * 60 * 1000
/** Refusals that take no work away: the host closes, the flow asked to skip a second run, the run is there already. */
const MEANT = new Set(["closed", "skipped", "run_exists"])

export class HostRunning extends Error {
  readonly pid?: number
  constructor(pid?: number) {
    super(`another openflow host${pid === undefined ? "" : ` (pid ${pid})`} holds .flows/.lock`)
    this.name = "HostRunning"
    this.pid = pid
  }
}

export type HostOptions = {
  root: string
  log?: (line: string) => void
  now?: () => Date
  /** Off for a host that only carries one run: it starts nothing on its own, but still notifies. */
  schedule?: boolean
  /** Wait before the second try of a notification; the third waits twice this. */
  notifyRetryMs?: number
  /** Done once this is the only host, before any run goes on. */
  first?: () => Promise<void>
}

export type Host = { engine: Engine; close(): Promise<void> }

export function hostStatus(root: string): { running: boolean; pid?: number } {
  let owner: { pid: number } | undefined
  try { owner = readLock(join(root, ".flows")) } catch { owner = undefined }
  return owner ? { running: true, pid: owner.pid } : { running: false }
}

const errorsOf = (problems: { path: string; message: string; severity: string }[]) =>
  problems.filter((p) => p.severity === "error").map((p) => `${p.path || "config.yaml"}: ${p.message}`).join("; ")

/** Changes when a file that matters changes. */
function signature(root: string): string {
  const out: string[] = []
  const add = (path: string) => {
    try {
      const stat = statSync(path)
      out.push(`${path}:${stat.mtimeMs}:${stat.size}`)
    } catch { /* missing */ }
  }
  add(join(root, ".flows", "config.yaml"))
  for (const dir of ["flows", "kinds", "domains", "prompts", "skills", "knowledge"]) {
    try {
      for (const name of readdirSync(join(root, ".flows", dir), { recursive: true })) add(join(root, ".flows", dir, String(name)))
    } catch { /* missing */ }
  }
  return out.sort().join("\n")
}

/** Keeps the instance of an unchanged provider. Running work holds the old object, so replaced ones close with the host. */
function providerSet(root: string, log: (line: string) => void) {
  const live = new Map<string, AgentProvider>()
  const keys = new Map<string, string>()
  const retired: AgentProvider[] = []
  return {
    live,
    update(config: FlowsConfig) {
      const fresh = createProviders(config, { root, log })
      for (const name of [...live.keys()]) {
        if (fresh.has(name)) continue
        retired.push(live.get(name)!)
        live.delete(name)
        keys.delete(name)
      }
      for (const [name, provider] of fresh) {
        const key = JSON.stringify([config.providers[name], config.sandbox])
        if (keys.get(name) === key) continue
        const old = live.get(name)
        if (old) retired.push(old)
        live.set(name, provider)
        keys.set(name, key)
      }
    },
    async close() {
      await Promise.allSettled([...retired, ...live.values()].map((provider) => provider.close?.()))
    },
  }
}

export async function startHost(options: HostOptions): Promise<Host> {
  const { root } = options
  const log = options.log ?? (() => {})
  const now = options.now ?? (() => new Date())
  const flowsDir = join(root, ".flows")
  try { statSync(flowsDir) } catch { throw new Error(`no .flows/ in ${root}: run openflow init`) }
  let lock: Lock
  try { lock = acquireLock(flowsDir) } catch (e) {
    if (e instanceof LockHeld) throw new HostRunning(e.owner?.pid)
    throw e
  }

  stopLeftovers(root, log)
  let engine: Engine | undefined
  const providers = providerSet(root, log)
  try {
    await options.first?.()
    const first = loadConfig(root)
    if (errorsOf(first.problems)) throw new Error(errorsOf(first.problems))
    let config = first.config
    let flows: LoadedFlow[] = loadFlows(root, config)
    let seen = signature(root)
    providers.update(config)

    const answer = answerer({ root, log, now, flows: () => flows })
    engine = new Engine({ root, config: () => config, providers: providers.live, skillText: (name) => skillText(root, name), now, answer })
    const running = engine
    const reload = () => {
      const next = signature(root)
      if (next === seen) return
      seen = next
      const loaded = loadConfig(root)
      const broken = errorsOf(loaded.problems)
      if (broken) log(`config not reloaded: ${broken}`)
      else {
        config = loaded.config
        providers.update(config)
      }
      flows = loadFlows(root, config)
    }

    const evals = hostedEvals(root, { log, lasting: options.schedule !== false })
    mkdirSync(inboxDir(root), { recursive: true })
    const watching = createWatch(root, log)
    const notifier = createNotifier({ root, log, now, config: () => config, targets: () => config.notify ?? [], quiet: () => config.quiet, retryMs: options.notifyRetryMs, restart: () => (options.schedule === false ? undefined : lastRestart(root, now().getTime())) })
    const digests = createDigests({ root, log, now, config: () => config, retryMs: options.notifyRetryMs })
    // Baselines come first: runs can end while the engine opens or takes a gesture.
    const records = createRecordWatch(root, log)
    watching.see(flows, now())
    records.see(flows, now())
    notifier.see()
    // Before the first attempt: without prices a cap has to ask.
    if (anyCap(readCaps(root, config))) await refreshCatalog(root, config, flows, CATALOG_AGE_MS)
    // Only a host that is meant to stay says that it was away. Made first: opening the runs notes the steps that were cut.
    const alive = options.schedule === false ? undefined : createAlive(root, now, log)
    await running.open()
    alive?.up(flows)
    for (const one of damagedRuns(root)) log(`run ${one.run} is not carried on, its journal is damaged (${one.why}): openflow repair ${one.run}`)
    const awake = createAwake(log)

    const triggers = new Triggers(root, log)
    const poller = createPoller(root, log, () => config)
    const dated = createOccurrences(root, log)
    let pruned = 0
    const housekeeping = () => {
      const at = now().getTime()
      if (at - pruned < PRUNE_MS) return
      pruned = at
      pruneInbox(root, Date.now())
      for (const id of pruneRuns(root, config.runs.keep_days, at, log)) log(`pruned ${id}`)
    }

    /** What a trigger asks for. A start that is refused is work nobody would miss: it is kept for a person to see. */
    const begin = async (firing: { flow: string; inputs: Record<string, Json>; run: string; trigger: string }): Promise<Applied> => {
      const result = await running.apply({ type: "start", ...firing } as unknown as Gesture)
      if (!result.ok && !MEANT.has(result.error)) keepRefused(root, { flow: firing.flow, inputs: firing.inputs, why: result.message, at: now().toISOString(), trigger: firing.trigger })
      return result
    }

    let closed = false
    let busy: Promise<void> | undefined
    let again = false
    const work = async () => {
      do {
        again = false
        try {
          reload()
          watching.see(flows, now())
          notifier.see()
          await drainInbox(root, async (gesture, sentAt, id) =>
            gesture.type === "eval" || gesture.type === "eval_stop" ? evals.apply(gesture, sentAt) : running.apply(gesture, sentAt, id), log)
          running.release()
          running.look()
          if (options.schedule !== false && !closed) {
            await triggers.tick(flows, now(), (flow, inputs, run) =>
              begin({ flow, inputs, run, trigger: "schedule" }), (run) => running.get(run)?.status === "waiting" && running.quiet(run))
            // A run started here may end at once and set off the next one.
            if (await watching.fire(flows, now(), begin)) again = true
            if (await dated.fire(flows, now(), begin)) again = true
            if (await records.fire(flows, now(), begin)) again = true
            poller.tick(flows, now(), begin)
          }
          alive?.tick(flows)
          awake.tick(!!config.keep_awake && running.working())
          notifier.tick()
          // A host that only carries one run sends no digest of the project.
          if (options.schedule !== false && !closed) digests.tick()
          housekeeping()
        } catch (e) {
          log(`host: ${(e as Error).message}`)
        }
      } while (again && !closed)
    }
    const kick = () => {
      if (closed) return
      if (busy) { again = true; return }
      busy = work().finally(() => { busy = undefined })
    }

    kick()
    await busy
    // Once every part has read its own.
    for (const one of lostStates(root)) log(`.flows/state/${one.file} could not be read and was started anew: ${one.means}`)
    const poll = setInterval(kick, POLL_MS)
    let watcher: FSWatcher | undefined
    try {
      watcher = watch(inboxDir(root), kick)
      watcher.on("error", () => watcher?.close())
    } catch { /* the poll covers it */ }

    let done: Promise<void> | undefined
    const close = () => done ??= (async () => {
      closed = true
      clearInterval(poll)
      watcher?.close()
      await busy
      await poller.close()
      await evals.close()
      await running.close()
      await notifier.flush()
      await digests.flush()
      awake.stop()
      alive?.end()
      await providers.close()
      lock.release()
    })()
    return { engine: running, close }
  } catch (e) {
    await engine?.close()
    await providers.close()
    lock.release()
    throw e
  }
}
