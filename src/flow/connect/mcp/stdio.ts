// A server run as a command: one JSON message a line on stdin and stdout, in a process group of its own.
import { spawn, type ChildProcess } from "node:child_process"
import { killGroup, stopGroup } from "../../providers/process.ts"
import { ConnectError } from "../error.ts"
import { mask, maskCut } from "../mask.ts"
import { answer, MAX_MESSAGE, MAX_TOTAL, readMessage, type Message } from "./wire.ts"

const STDERR_KEPT = 4096
const running = new Set<ChildProcess>()
let guarded = false

/** Detached groups outlive a host that exits without closing them. */
function guard(child: ChildProcess) {
  running.add(child)
  if (guarded) return
  guarded = true
  process.on("exit", () => { for (const one of running) killGroup(one, "SIGKILL") })
}

export type StdioOptions = { argv: string[]; cwd: string; env: NodeJS.ProcessEnv; graceMs: number; stderr: (chunk: Buffer) => void }

export function stdio(options: StdioOptions) {
  const child = spawn(options.argv[0]!, options.argv.slice(1), { cwd: options.cwd, env: options.env, detached: true, stdio: ["pipe", "pipe", "pipe"] })
  guard(child)
  const waiting = new Map<number | string, { resolve: (m: Message) => void; reject: (e: Error) => void }>()
  let dead: ConnectError | undefined
  let tail = Buffer.alloc(0)
  let cut = false
  let parts: Buffer[] = []
  let held = 0
  let total = 0

  const said = () => {
    const text = tail.toString("utf8")
    const clean = (cut ? maskCut(text) : mask(text)).trim()
    return clean ? `: ${clean.slice(-500)}` : ""
  }
  const die = (error: ConnectError) => {
    dead ??= error
    for (const one of waiting.values()) one.reject(dead)
    waiting.clear()
    killGroup(child, "SIGKILL")
  }
  const write = (message: Message) => { if (!dead) child.stdin!.write(`${JSON.stringify(message)}\n`) }
  const line = (text: string) => {
    if (!text.trim()) return
    const message = readMessage(text)
    if (message.method !== undefined) {
      if (message.id !== undefined) write(answer(message))
      return
    }
    const one = waiting.get(message.id!)
    waiting.delete(message.id!)
    one?.resolve(message)
  }

  child.stdin!.on("error", () => { /* the server closed it: `close` reports why */ })
  child.stdout!.on("data", (chunk: Buffer) => {
    if (dead) return
    total += chunk.length
    let start = 0
    try {
      if (total > MAX_TOTAL) throw new ConnectError("too_large", "the server sent more than 20 MB", false)
      for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, start)) {
        parts.push(chunk.subarray(start, end))
        if (held + end - start > MAX_MESSAGE) throw new ConnectError("too_large", "the server sent a message larger than 5 MB", false)
        line(Buffer.concat(parts).toString("utf8"))
        parts = []
        held = 0
        start = end + 1
      }
      parts.push(chunk.subarray(start))
      held += chunk.length - start
      if (held > MAX_MESSAGE) throw new ConnectError("too_large", "the server sent a message larger than 5 MB", false)
    } catch (e) {
      die(e as ConnectError)
    }
  })
  child.stderr!.on("data", (chunk: Buffer) => {
    options.stderr(chunk)
    cut ||= tail.length + chunk.length > STDERR_KEPT
    tail = Buffer.concat([tail, chunk]).subarray(-STDERR_KEPT)
  })
  child.on("error", (e) => die(new ConnectError("mcp_spawn", `cannot start ${options.argv[0]}: ${e.message}`, false)))
  // `close`, not `exit`: what the server said last is still to be read.
  child.on("close", (code, signal) => die(new ConnectError("mcp_closed", `the server ended (${signal ?? `exit code ${code}`}) before it answered${said()}`)))

  return {
    notify: write,
    request(message: Message): Promise<Message> {
      if (dead) return Promise.reject(dead)
      return new Promise((resolve, reject) => {
        waiting.set(message.id!, { resolve, reject })
        write(message)
      })
    },
    /** Fails whatever is still waiting and ends the whole process group. */
    async close(why = new ConnectError("mcp_closed", "closed")): Promise<void> {
      dead ??= why
      for (const one of waiting.values()) one.reject(dead)
      waiting.clear()
      child.stdin!.end()
      await stopGroup(child, options.graceMs)
      running.delete(child)
      child.stdout!.destroy()
      child.stderr!.destroy()
    },
  }
}
