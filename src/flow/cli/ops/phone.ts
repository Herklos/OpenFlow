// `phone`: answer questions from a phone. Everything here is done at the desk.
import { createServer, type AddressInfo } from "node:net"
import { createInterface } from "node:readline/promises"
import { hostStatus } from "../../host/index.ts"
import { closeAddress, openAddress, tailscale, whereAmI, whose, type Exec } from "../../phone/network.ts"
import { changePhones, CODE_MS, confirmPhone, livePhones, newCode, readPhones, removePhone, usePort } from "../../phone/store.ts"
import { CliError, parse, projectRoot, USAGE, type Command, type Context } from "../common.ts"

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Two rows of the code per line, dark on light whatever the terminal. */
export async function drawQr(text: string): Promise<string[]> {
  const { encodeQr } = await import("../../../../apps/openboard/src/settings/devices/qr.ts")
  const { size, modules } = encodeQr(text)
  const dark = (y: number, x: number) => modules[y]?.[x] ?? false
  const lines: string[] = []
  for (let y = -2; y < size + 2; y += 2) {
    let line = ""
    for (let x = -2; x < size + 2; x++) line += dark(y, x) ? (dark(y + 1, x) ? "█" : "▀") : dark(y + 1, x) ? "▄" : " "
    lines.push(`\x1b[30;107m${line}\x1b[0m`)
  }
  return lines
}

function atDesk() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new CliError("run this yourself in a terminal: a script may not do it")
}

function list(context: Context, root: string, json: boolean): number {
  const state = readPhones(root)
  const phones = livePhones(state).filter((p) => p.status === "active").map(({ id, name, created_at, seen_at, push }) => ({ id, name, created_at, seen_at, notifications: !!push }))
  if (json) {
    context.out(JSON.stringify({ on: state.on, address: state.host && `https://${state.host}`, phones }))
    return 0
  }
  context.out(state.on ? `on: https://${state.host}` : "off: turn it on with openflow phone on")
  for (const p of phones) context.out(`${p.id}  ${p.name}  last seen ${new Date(p.seen_at).toLocaleString("sv-SE")}${p.notifications ? "" : "  no notifications"}`)
  if (state.on && !phones.length) context.out("no phone is paired: openflow phone add")
  if (state.on && !hostStatus(root).running) context.out("a phone reaches this only while openflow up runs")
  return 0
}

/** Whether the door of the running host is open. */
const isOpen = (root: string, state = readPhones(root)) => state.open !== undefined && state.open === hostStatus(root).pid

/** Tries the address once, on a port of our own, so that what Tailscale has to say is said here. */
export async function turnOn(root: string, exec: Exec): Promise<string> {
  const { host, login } = await whereAmI(exec)
  const before = readPhones(root)
  if (!before.on || !isOpen(root, before) || before.host !== host) {
    const trial = createServer((socket) => socket.destroy())
    await new Promise<void>((done, fail) => { trial.once("error", fail); trial.listen(0, "127.0.0.1", done) })
    const { port } = trial.address() as AddressInfo
    usePort(root, port)
    try {
      await openAddress(exec, host, port, before.ports)
      await closeAddress(exec, host, [port])
    } finally { trial.close() }
  }
  // Passkeys belong to an address: under another name the phones paired before cannot answer.
  const moved = before.host !== undefined && before.host !== host
  changePhones(root, (state) => {
    Object.assign(state, { on: true, host, login })
    if (moved) state.phones = []
  })
  return `on: https://${host}, for the devices of ${login} on your private network${moved ? "\nthis computer has another name now: pair the phones again" : ""}`
}

export async function turnOff(root: string, exec: Exec): Promise<void> {
  const { host, ports } = readPhones(root)
  changePhones(root, (state) => { state.on = false; delete state.code })
  if (host && ports) await closeAddress(exec, host, ports)
}

/** A code shown while another program answers at the address would be given to that program. */
export async function mustBeOurs(root: string, exec: Exec): Promise<void> {
  const state = readPhones(root)
  if (!state.on) throw new CliError("turn it on first: openflow phone on")
  if (!isOpen(root, state)) throw new CliError("start openflow up in another terminal first, and see what it says about the phone")
  if (await whose(exec, state.host!, state.port!) !== "ours") throw new CliError(`https://${state.host} does not lead to OpenFlow: see tailscale serve status. Nothing was paired`)
}

async function add(context: Context, root: string): Promise<number> {
  atDesk()
  await mustBeOurs(root, tailscale)
  const state = readPhones(root)
  const known = new Set(state.phones.map((p) => p.id))
  const code = newCode(root)
  const end = Date.now() + 2 * CODE_MS
  for (const line of await drawQr(`https://${state.host}/#pair=${code}`)) context.out(line)
  context.out(`scan this with the phone, with Tailscale on, or open https://${state.host} and type ${code}`)
  context.out("the code works once, for 2 minutes; Ctrl+C gives up")
  while (Date.now() < end) {
    await sleep(500)
    const now = readPhones(root)
    const phone = livePhones(now).find((p) => p.status === "pending" && !known.has(p.id))
    if (!phone) {
      if (!now.code && !now.phones.some((p) => !known.has(p.id)) && Date.now() > end - CODE_MS) break
      continue
    }
    const ask = createInterface({ input: process.stdin, output: process.stdout })
    let yes: boolean
    try { yes = /^y(es)?$/i.test((await ask.question(`"${phone.name}" wants to pair and shows ${phone.number}. Is it your phone, with this number? [y/N] `)).trim()) } finally { ask.close() }
    if (!yes) {
      removePhone(root, phone.id)
      context.out("not paired")
      return 1
    }
    try { await mustBeOurs(root, tailscale) } catch (e) {
      removePhone(root, phone.id)
      throw e
    }
    if (!confirmPhone(root, phone.id)) throw new CliError("that took too long: try again")
    context.out(`paired: ${phone.name}. Remove it with openflow phone remove ${phone.id}`)
    return 0
  }
  throw new CliError("no phone came: try again")
}

export const phone: Command = async (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 2, USAGE.phone)
  const root = projectRoot(context.cwd)
  const [sub, name] = args.args
  if (sub === undefined) return list(context, root, args.flag("json"))
  if (sub === "on" && name === undefined) {
    atDesk()
    context.out(await turnOn(root, tailscale))
    context.out("next: openflow phone add, while openflow up runs")
    return 0
  }
  if (sub === "off" && name === undefined) {
    await turnOff(root, tailscale)
    context.out("off: no phone can reach this project. The paired phones are kept; openflow phone remove takes one out")
    return 0
  }
  if (sub === "add" && name === undefined) return add(context, root)
  if (sub === "remove" && name !== undefined) {
    const found = readPhones(root).phones.filter((p) => p.id === name || p.name === name)
    if (found.length !== 1) throw new CliError(found.length ? `several phones are named "${name}": use the id (openflow phone)` : `no phone "${name}": openflow phone lists them`)
    removePhone(root, found[0]!.id)
    context.out(`removed: ${found[0]!.name}`)
    return 0
  }
  throw new CliError(`usage: openflow ${USAGE.phone}`)
}
