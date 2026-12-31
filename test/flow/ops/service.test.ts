// The service file and the commands around it, against a fake systemctl: nothing on this machine is enabled.
import assert from "node:assert/strict"
import { chmodSync, existsSync, readFileSync, realpathSync, statSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { rotatingLog, pageAddress } from "../../../src/flow/ops/service-log.ts"
import { serviceFor, serviceName } from "../../../src/flow/ops/service.ts"
import { project, stop, until } from "../cli/helpers.ts"

const base = { root: "/srv/my shop", node: "/opt/node 22/bin/node", bin: "/opt/openflow/bin/openflow", home: "/home/u", uid: 501, env: { PATH: "/usr/bin:/a b", TOKEN: "secret-value" } }

test("the unit has absolute quoted paths, a name per project and no keys", () => {
  const unit = serviceFor({ ...base, platform: "linux" })
  assert.match(unit.file, /^\/home\/u\/\.config\/systemd\/user\/openflow-my-shop-[0-9a-f]{6}\.service$/)
  assert.match(unit.text, /^ExecStart="\/opt\/node 22\/bin\/node" "\/opt\/openflow\/bin\/openflow" service run$/m)
  assert.match(unit.text, /^WorkingDirectory=\/srv\/my shop$/m)
  assert.match(unit.text, /^EnvironmentFile=-\/home\/u\/\.config\/openflow\/my-shop-[0-9a-f]{6}\.env$/m)
  assert.ok(!`${unit.text}${unit.envText}`.includes("secret-value"))
  assert.equal(unit.envText, 'PATH="/usr/bin:/a b"\n')
  assert.notEqual(serviceName("/a/shop"), serviceName("/b/shop"))
  assert.match(serviceFor({ ...base, platform: "linux", root: "/srv/50% $x" }).text, /WorkingDirectory=\/srv\/50%% \$x/)
  assert.throws(() => serviceFor({ ...base, platform: "win32" }), /no service for win32/)
})

test("the LaunchAgent reads the environment file itself", () => {
  const agent = serviceFor({ ...base, platform: "darwin", root: "/Users/u/a&b" })
  assert.match(agent.file, /Library\/LaunchAgents\/dev\.openflow\.a-b-[0-9a-f]{6}\.plist$/)
  assert.match(agent.text, /<string>\/Users\/u\/a&amp;b<\/string>/)
  assert.match(agent.text, /\. &quot;|\. "\$1"/)
  assert.deepEqual(agent.install[1]!.slice(0, 3), ["launchctl", "bootstrap", "gui/501"])
})

test("install shows the file and asks; with --yes it writes and calls systemctl; remove undoes it", { skip: process.platform !== "linux" }, (t) => {
  const p = project(t, {})
  const root = realpathSync(p.root)
  p.write("fake/systemctl", `#!/bin/sh\necho "$@" >> "${p.root}/calls"\necho active\n`)
  chmodSync(join(p.root, "fake/systemctl"), 0o755)
  const env = { XDG_CONFIG_HOME: join(p.root, "xdg"), PATH: `${join(p.root, "fake")}:${process.env.PATH}` }
  const asked = p.cli(["service", "install"], env)
  assert.equal(asked.code, 1)
  assert.match(asked.out, /ExecStart=/)
  assert.match(asked.err, /no terminal.*--yes/)
  assert.ok(!existsSync(join(p.root, "xdg")))

  const done = p.cli(["service", "install", "--yes"], env)
  assert.equal(done.code, 0, done.err)
  const name = `openflow-${serviceName(root)}.service`
  const unit = join(p.root, "xdg/systemd/user", name)
  assert.match(readFileSync(unit, "utf8"), new RegExp(`WorkingDirectory=${root}`))
  assert.equal(statSync(join(p.root, "xdg/openflow", `${serviceName(root)}.env`)).mode & 0o777, 0o600)
  assert.deepEqual(readFileSync(join(p.root, "calls"), "utf8").trim().split("\n"), ["--user daemon-reload", `--user enable ${name}`, `--user restart ${name}`])
  assert.match(p.cli(["service", "status"], env).out, /state {4}active/)
  assert.equal(p.cli(["service", "remove"], env).code, 0)
  assert.ok(!existsSync(unit))
  assert.match(readFileSync(join(p.root, "calls"), "utf8"), new RegExp(`--user disable --now ${name}\\n--user daemon-reload\\n$`))
})

test("the service may stay after a logout only with a yes of its own", { skip: process.platform !== "linux" }, (t) => {
  const p = project(t, {})
  for (const [name, said] of [["systemctl", "active"], ["loginctl", "no"]]) {
    p.write(`fake/${name}`, `#!/bin/sh\necho "${name} $@" >> "${p.root}/calls"\necho ${said}\n`)
    chmodSync(join(p.root, "fake", name!), 0o755)
  }
  const env = { XDG_CONFIG_HOME: join(p.root, "xdg"), PATH: `${join(p.root, "fake")}:${process.env.PATH}` }
  const done = p.cli(["service", "install", "--yes"], env)
  assert.equal(done.code, 0, done.err)
  assert.match(done.out, /it stops when you log out, unless you allow it to stay: loginctl enable-linger \d+/)
  const calls = readFileSync(join(p.root, "calls"), "utf8")
  assert.match(calls, /loginctl show-user \d+ --property=Linger/)
  assert.doesNotMatch(calls, /enable-linger/)
  p.write("fake/loginctl", "#!/bin/sh\necho yes\n")
  assert.doesNotMatch(p.cli(["service", "install", "--yes"], env).out, /log out/)
})

test("doctor warns when a flow acts alone and nothing starts OpenFlow again", { skip: process.platform !== "linux" }, (t) => {
  const p = project(t, { quiet: "version: 1\nnodes:\n  a: { type: set, values: { x: 1 } }\n" })
  const env = { XDG_CONFIG_HOME: join(p.root, "xdg") }
  assert.match(p.cli(["doctor"], env).out, /^ok +service +not installed/m)
  p.write(".flows/flows/daily.yaml", "version: 1\nnodes:\n  a: { type: set, values: { x: 1 } }\ntriggers: [{ type: schedule, every: 1d }]\n")
  assert.match(p.cli(["doctor"], env).out, /^warn +service +not installed: after a restart of the computer nothing starts daily until you run openflow up/m)
})

test("the log is moved aside when it grows, and keeps the page address", (t) => {
  const p = project(t, {})
  const file = join(p.root, "service.log")
  const log = rotatingLog(file, 60)
  for (const line of ["one".repeat(20), "two", "http://127.0.0.1:4400/#t=abc"]) log(line)
  assert.match(readFileSync(`${file}.1`, "utf8"), /one/)
  assert.equal(pageAddress(file), "http://127.0.0.1:4400/#t=abc")
})

test("service run is `up` with its lines in the log", async (t) => {
  const p = project(t, {})
  const host = p.start(["service", "run"])
  const log = join(p.root, ".flows/state/service.log")
  await until(() => existsSync(log) && readFileSync(log, "utf8").includes("host running"))
  assert.ok(pageAddress(log))
  assert.equal(await stop(host.child), 0)
})
