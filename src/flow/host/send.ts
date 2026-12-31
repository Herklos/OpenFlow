// One delivery of one notification: a command that reads it on stdin, or a POST.
import { spawn } from "node:child_process"
import { createHmac } from "node:crypto"
import type { Digest } from "../ops/digest.ts"
import type { Notify } from "../types.ts"
import type { LimitWarning, Notification, RestartNote } from "./notify.ts"

export const TIMEOUT_MS = 10_000

function pipe(root: string, command: string[], body: string): Promise<string | undefined> {
  return new Promise((done) => {
    const [file, ...args] = command
    const child = spawn(file!, args, { cwd: root, stdio: ["pipe", "ignore", "ignore"], shell: false, detached: true })
    let late = false
    const timer = setTimeout(() => {
      late = true
      try { process.kill(-child.pid!, "SIGKILL") } catch { child.kill("SIGKILL") }
    }, TIMEOUT_MS)
    const end = (problem?: string) => {
      clearTimeout(timer)
      done(problem)
    }
    child.on("error", (e: NodeJS.ErrnoException) => end(`the command did not start (${e.code ?? "error"})`))
    child.on("exit", (code, signal) => end(late ? "the command took too long" : code === 0 ? undefined : `the command ended with ${code ?? signal}`))
    // A command that does not read its input is no failure.
    child.stdin.on("error", () => {})
    child.stdin.end(`${body}\n`)
  })
}

async function post(target: { url: string; secret_env?: string }, body: string): Promise<string | undefined> {
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  if (target.secret_env) {
    const secret = process.env[target.secret_env]
    if (!secret) return `${target.secret_env} is not set`
    headers["X-OpenFlow-Signature"] = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`
  }
  try {
    const reply = await fetch(target.url, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) })
    await reply.body?.cancel()
    return reply.ok ? undefined : `the address answered ${reply.status}`
  } catch (e) {
    // The address can hold a token, so it stays out of the message.
    return (e as Error).name === "TimeoutError" ? "the address took too long" : "the address could not be reached"
  }
}

/** Undefined when it was delivered, else why not. */
export function deliver(root: string, target: Notify, notification: Notification | LimitWarning | RestartNote | Digest): Promise<string | undefined> {
  const body = JSON.stringify(notification)
  return "command" in target ? pipe(root, target.command, body) : post(target, body)
}
