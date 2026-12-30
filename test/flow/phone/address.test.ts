// Whoever answers at the phones' address can show any page there, so it only ever leads to our own open door.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { join } from "node:path"
import { after, test } from "node:test"
import { mustBeOurs, turnOff, turnOn } from "../../../src/flow/cli/ops/phone.ts"
import { startHost } from "../../../src/flow/host/index.ts"
import { createDoor } from "../../../src/flow/phone/door.ts"
import { keepDoor } from "../../../src/flow/phone/keep.ts"
import { changePhones, readPhones } from "../../../src/flow/phone/store.ts"
import { readRun } from "../../../src/flow/run/index.ts"
import { ROOT } from "../../helpers.ts"
import { start } from "../run/helpers.ts"
import { HOST, network, project, setup } from "./helpers.ts"

const listening = (port: number) => new Promise<boolean>((done) => {
  const one = createServer().once("error", () => done(true)).listen(port, "127.0.0.1", () => one.close(() => done(false)))
})
const serve = (target: string) => ({ Web: { [HOST]: { Handlers: { "/": { Proxy: target } } } } })

test("turning on tries the address and leaves nothing open; the host opens it on a port nobody knew", async () => {
  const p = project({})
  const net = network()
  await turnOn(p.root, net.exec)
  assert.equal(net.target(), undefined)
  await assert.rejects(mustBeOurs(p.root, net.exec), /start openflow up/)
  const ports = new Set<number>()
  for (let i = 0; i < 3; i++) {
    let door!: Awaited<ReturnType<typeof keepDoor>>
    const host = await startHost({ root: p.root, schedule: false, first: async () => { door = await keepDoor(p.root, () => {}, net.exec) } })
    const port = readPhones(p.root).port!
    ports.add(port)
    assert.equal(net.target(), `http://127.0.0.1:${port}`)
    await mustBeOurs(p.root, net.exec)
    await door.close()
    assert.equal(net.target(), undefined, "a stopped host leaves no address behind")
    await assert.rejects(mustBeOurs(p.root, net.exec), /start openflow up/)
    await host.close()
  }
  assert.ok(ports.size > 1)
})

test("the port is ours before the address leads to it, and the address is gone before the port is free", async () => {
  const p = project({})
  const net = network()
  const held: boolean[] = []
  const probe = { ...net, exec: (async (args) => {
    const answer = await net.exec(args)
    // After it opens, and after it closes, the port still has to be ours.
    if (args[0] === "serve" && args[1] !== "status") held.push(spawnSync(process.execPath, ["-e", `require("net").connect(${readPhones(p.root).port}, "127.0.0.1").on("connect", () => process.exit(0)).on("error", () => process.exit(1))`]).status === 0)
    return answer
  }) as typeof net.exec }
  await turnOn(p.root, net.exec)
  const door = createDoor({ root: p.root, exec: probe.exec })
  await door.tick()
  const port = readPhones(p.root).port!
  assert.ok(await listening(port))
  await door.close()
  assert.deepEqual(held, [true, true])
  assert.equal(await listening(port), false)
})

test("the door is open before any run goes on after a crash", async () => {
  const p = project({ quick: "version: 1\nnodes:\n  a: { type: wait, duration: 300ms }\nedges: []\n" })
  const net = network()
  const engine = await p.engine()
  const run = await start(engine, "quick")
  await engine.close()
  await turnOn(p.root, net.exec)
  const before = readRun(p.root, run)!.status
  assert.notEqual(before, "succeeded")
  let seen: unknown[] = []
  let door!: Awaited<ReturnType<typeof keepDoor>>
  const host = await startHost({ root: p.root, schedule: false, first: async () => {
    door = await keepDoor(p.root, () => {}, net.exec)
    seen = [net.target() !== undefined, readRun(p.root, run)!.status]
  } })
  after(async () => { await door.close(); await host.close() })
  await host.engine.idle(run)
  assert.deepEqual(seen, [true, before])
  assert.equal(readRun(p.root, run)!.status, "succeeded")
})

test("an address of a host that died is taken back; another program's is left, and no code is given", async () => {
  const p = project({})
  const net = network()
  await turnOn(p.root, net.exec)
  const first = createDoor({ root: p.root, exec: net.exec })
  await first.tick()
  const before = net.config
  await first.close()
  net.config = before
  const second = createDoor({ root: p.root, exec: net.exec })
  after(() => second.close())
  await second.tick()
  assert.notDeepEqual(net.config, before)
  assert.equal(net.target(), `http://127.0.0.1:${readPhones(p.root).port}`)
  await second.close()

  net.config = serve("http://127.0.0.1:9")
  const logs: string[] = []
  const third = createDoor({ root: p.root, exec: net.exec, log: (line) => logs.push(line) })
  after(() => third.close())
  await third.tick()
  assert.match(logs.join(), /already serves/)
  await assert.rejects(mustBeOurs(p.root, net.exec), /start openflow up/)
  assert.equal(net.target(), "http://127.0.0.1:9")
  await assert.rejects(turnOn(p.root, net.exec), /already serves/)
  await turnOff(p.root, net.exec)
  assert.equal(net.target(), "http://127.0.0.1:9")
})

test("when the address leads elsewhere while the door is open, all is shut and every phone is out", async (t) => {
  for (const config of [serve("http://127.0.0.1:9"), "funnel", "path", { TCP: { 8443: { TCPForward: "127.0.0.1:9" } } }, { Foreground: { a: serve("http://127.0.0.1:9") } }] as any[]) {
    const s = await setup()
    await s.pair()
    if (config === "path") s.net.config.Web[HOST].Handlers["/app.js"] = { Proxy: "http://127.0.0.1:9" }
    else s.net.config = config === "funnel" ? { ...s.net.config, AllowFunnel: { [HOST]: true } } : config
    await assert.rejects(mustBeOurs(s.root, s.net.exec))
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 60_000 })
    await s.door.tick()
    t.mock.timers.reset()
    const { on, phones } = readPhones(s.root)
    assert.deepEqual([on, phones.length], [false, 0])
    assert.match(s.logs.join(), /LED ELSEWHERE/)
    await assert.rejects(s.call("/"))
  }
})

const failing = (net: ReturnType<typeof network>) => {
  const flaky: { down: number; fail: number; exec: typeof net.exec } = { down: 0, exec: ((args) => {
    if (flaky.down > 0 && args[1] === "status") { flaky.down--; return { ok: false, out: "no answer" } }
    const answer = net.exec(args)
    if (args[1] === "--bg" && flaky.fail) { flaky.down = flaky.fail; flaky.fail = 0 }
    return answer
  }), fail: 0 }
  return flaky
}

test("when Tailscale fails on the way, the port stays ours for as long as the address may lead to it", async (t) => {
  const p = project({})
  const net = network()
  await turnOn(p.root, net.exec)
  const flaky = failing(net)
  flaky.fail = 3
  const door = createDoor({ root: p.root, exec: flaky.exec })
  after(() => door.close())
  await door.tick()
  const port = readPhones(p.root).port!
  assert.equal(net.target(), `http://127.0.0.1:${port}`)
  assert.ok(await listening(port))
  assert.equal(readPhones(p.root).open, undefined)
  flaky.down = 0
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 60_000 })
  await door.tick()
  t.mock.timers.reset()
  assert.equal(readPhones(p.root).open, process.pid)
  // Turned off, with the first tries to close failing.
  changePhones(p.root, (state) => { state.on = false })
  flaky.down = 2
  await door.tick()
  await door.tick()
  assert.ok(await listening(port))
  await door.tick()
  assert.equal(net.target(), undefined)
  assert.equal(await listening(port), false)
})

test("off closes an address that an earlier door left, and says when it cannot", async () => {
  const p = project({})
  const net = network()
  await turnOn(p.root, net.exec)
  const flaky = failing(net)
  const logs: string[] = []
  const door = createDoor({ root: p.root, exec: flaky.exec, log: (line) => logs.push(line) })
  await door.tick()
  flaky.down = 1
  await door.close()
  assert.match(logs.join(), /STILL OPEN/)
  flaky.down = 1
  await assert.rejects(turnOff(p.root, flaky.exec), /no answer/)
  await turnOff(p.root, flaky.exec)
  assert.equal(net.target(), undefined)
})

test("a closed terminal, an early and a double Ctrl+C close the address", async () => {
  for (const [name, when, twice] of [["SIGHUP", "running, Ctrl"], ["SIGINT", "phone: https"], ["SIGINT", "running, Ctrl", true]] as const) {
    const p = project({})
    const net = network()
    await turnOn(p.root, net.exec)
    const bin = join(p.root, "bin")
    mkdirSync(bin)
    // A stand-in for the tailscale command that keeps its config in a file.
    writeFileSync(join(bin, "tailscale"), `#!${process.execPath}
const fs = require("fs"), file = ${JSON.stringify(join(p.root, "serve.json"))}, args = process.argv.slice(2)
if (args[1] === "status") process.stdout.write(fs.existsSync(file) ? fs.readFileSync(file) : "{}")
else fs.writeFileSync(file, args.at(-1) === "off" ? "{}" : JSON.stringify({ Web: { ${JSON.stringify(HOST)}: { Handlers: { "/": { Proxy: args.at(-1) } } } } }))
`, { mode: 0o755 })
    const child = spawn(process.execPath, [join(ROOT, "src/flow/cli/main.ts"), "up", "--no-web"], { cwd: p.root, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } })
    let out = ""
    await new Promise<void>((done, fail) => {
      const on = (chunk: Buffer) => { out += chunk; if (out.includes(when)) done() }
      child.stdout.on("data", on)
      child.stderr.on("data", on)
      child.once("exit", () => fail(new Error(out)))
    })
    assert.match(readFileSync(join(p.root, "serve.json"), "utf8"), /127\.0\.0\.1/)
    const ended = new Promise((done) => child.once("exit", done))
    child.kill(name)
    if (twice) setTimeout(() => child.kill(name), 30)
    await ended
    assert.equal(readFileSync(join(p.root, "serve.json"), "utf8"), "{}", name)
  }
})
