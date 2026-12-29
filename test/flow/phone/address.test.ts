// Whoever answers at the phones' address can show any page there, so it only ever leads to our own open door.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createServer } from "node:net"
import { after, test } from "node:test"
import { mustBeOurs, turnOff, turnOn } from "../../../src/flow/cli/ops/phone.ts"
import { startHost } from "../../../src/flow/host/index.ts"
import { createDoor } from "../../../src/flow/phone/door.ts"
import { keepDoor } from "../../../src/flow/phone/keep.ts"
import { readPhones } from "../../../src/flow/phone/store.ts"
import { readRun } from "../../../src/flow/run/index.ts"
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
  assert.throws(() => mustBeOurs(p.root, net.exec), /start openflow up/)
  const ports = new Set<number>()
  for (let i = 0; i < 3; i++) {
    let door!: Awaited<ReturnType<typeof keepDoor>>
    const host = await startHost({ root: p.root, schedule: false, first: async () => { door = await keepDoor(p.root, () => {}, net.exec) } })
    const port = readPhones(p.root).port!
    ports.add(port)
    assert.equal(net.target(), `http://127.0.0.1:${port}`)
    mustBeOurs(p.root, net.exec)
    await door.close()
    assert.equal(net.target(), undefined, "a stopped host leaves no address behind")
    assert.throws(() => mustBeOurs(p.root, net.exec), /start openflow up/)
    await host.close()
  }
  assert.ok(ports.size > 1)
})

test("the port is ours before the address leads to it, and the address is gone before the port is free", async () => {
  const p = project({})
  const net = network()
  const held: boolean[] = []
  const probe = { ...net, exec: ((args) => {
    const answer = net.exec(args)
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
  let seen: unknown[] = []
  let door!: Awaited<ReturnType<typeof keepDoor>>
  const host = await startHost({ root: p.root, schedule: false, first: async () => {
    door = await keepDoor(p.root, () => {}, net.exec)
    seen = [net.target() !== undefined, readRun(p.root, run)!.status]
  } })
  after(async () => { await door.close(); await host.close() })
  await host.engine.idle(run)
  assert.deepEqual(seen, [true, "running"])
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
  await third.tick()
  assert.match(logs.join(), /already serves/)
  assert.throws(() => mustBeOurs(p.root, net.exec), /start openflow up/)
  assert.equal(net.target(), "http://127.0.0.1:9")
  await assert.rejects(turnOn(p.root, net.exec), /already serves/)
  turnOff(p.root, net.exec)
  assert.equal(net.target(), "http://127.0.0.1:9")
})

test("when the address leads elsewhere while the door is open, all is shut and every phone is out", async (t) => {
  for (const config of [serve("http://127.0.0.1:9"), "funnel", { Foreground: { a: serve("http://127.0.0.1:9") } }] as any[]) {
    const s = await setup()
    await s.pair()
    s.net.config = config === "funnel" ? { ...s.net.config, AllowFunnel: { [HOST]: true } } : config
    assert.throws(() => mustBeOurs(s.root, s.net.exec))
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 60_000 })
    await s.door.tick()
    t.mock.timers.reset()
    const { on, phones } = readPhones(s.root)
    assert.deepEqual([on, phones.length], [false, 0])
    assert.match(s.logs.join(), /LED ELSEWHERE/)
    await assert.rejects(s.call("/"))
  }
})
