// The archive of a release, and what publishes it.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parse } from "yaml"
import { ROOT, built } from "../../helpers.ts"
import { sandboxUsable } from "../../../src/sandbox.ts"

const read = (p: string) => readFileSync(join(ROOT, p), "utf8")

test("scripts/release.sh never publishes: no tag, push, release or upload command in it", () => {
  const p = join(ROOT, "scripts/release.sh")
  assert.ok(statSync(p).mode & 0o100, "executable")
  const code = readFileSync(p, "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n")
  for (const bad of [/\bgit\s+(tag|push|remote)\b/, /\bgh\s/, /\bnpm\s+publish\b/, /\bcurl\b/, /\bwget\b/, /github\.com/])
    assert.doesNotMatch(code, bad)
  assert.match(code, /shasum -a 256/)
  assert.match(code, /^export COPYFILE_DISABLE=1$/m)
  assert.match(code, /tar_supports\(\)/)
  assert.match(code, /tar "\$1" -cf \/dev\/null -T \/dev\/null/)
  assert.doesNotMatch(code, /tar --help/)
  assert.match(code, /TAR_FLAGS\+=\(--no-xattrs\)/)
  assert.match(code, /TAR_FLAGS\+=\(--no-mac-metadata\)/)
  assert.match(code, /tar \$\{TAR_FLAGS\[@\]\+"\$\{TAR_FLAGS\[@\]\}"\} -czf/)
})

test("release.sh flag detection does not need --help text and empty TAR_FLAGS is set -u safe", () => {
  const bin = mkdtempSync(join(tmpdir(), "openflow-fake-tar-"))
  const fake = join(bin, "tar")
  const realTar = execFileSync("bash", ["-c", "command -v tar"], { encoding: "utf8" }).trim()
  // Fake tar: --help lists nothing; --no-* probes fail; other ops delegate to the real tar.
  writeFileSync(fake, `#!/bin/bash
case "$*" in
  *--help*) exit 0 ;;
  *--no-xattrs*|*--no-mac-metadata*) exit 1 ;;
esac
exec ${JSON.stringify(realTar)} "$@"
`, { mode: 0o755 })
  const snippet = `
set -euo pipefail
export PATH=${JSON.stringify(bin)}:$PATH
tar_supports() { tar "$1" -cf /dev/null -T /dev/null >/dev/null 2>&1; }
TAR_FLAGS=()
if tar_supports --no-xattrs; then TAR_FLAGS+=(--no-xattrs); fi
if tar_supports --no-mac-metadata; then TAR_FLAGS+=(--no-mac-metadata); fi
test "\${#TAR_FLAGS[@]}" -eq 0
tar \${TAR_FLAGS[@]+"\${TAR_FLAGS[@]}"} -cf /dev/null -T /dev/null
echo ok
`
  const r = spawnSync("bash", ["-c", snippet], { encoding: "utf8", env: process.env })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^ok$/m)
  rmSync(bin, { recursive: true, force: true })
})
test("release.sh builds the archive, checksums it, installs it in a temp dir and runs doctor there; no tag or ref changes", { skip: !sandboxUsable() && "sandbox not usable" }, () => {
  const out = mkdtempSync(join(tmpdir(), "openflow-release-"))
  const refs = () => execFileSync("git", ["for-each-ref"], { cwd: ROOT, encoding: "utf8" })
  const before = refs()
  const r = spawnSync("bash", [join(ROOT, "scripts/release.sh")], { cwd: ROOT, encoding: "utf8", env: { ...process.env, OPENFLOW_RELEASE_OUT: out } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const version = JSON.parse(read("package.json")).version as string
  assert.deepEqual(readdirSync(out).sort(), ["SHA256SUMS", `openflow-${version}.tar.gz`])
  assert.match(readFileSync(join(out, "SHA256SUMS"), "utf8"), new RegExp(`^[0-9a-f]{64}\\s+openflow-${version.replaceAll(".", "\\.")}\\.tar\\.gz$`, "m"))
  assert.match(r.stdout, /sha256: [0-9a-f]{64}/)
  assert.match(r.stdout, /doctor ok/)
  const names = execFileSync("tar", ["-tzf", join(out, `openflow-${version}.tar.gz`)], { encoding: "utf8" })
  for (const p of ["bin/openflow", "dist/flow-cli.js", "dist/flow-plugin.js", "dist/flow-gateway-plugin.js", "dist/flow-app.json", "templates/flows/config.yaml", "templates/kinds/", "templates/packs/", "docs/FLOWS.md", "docs/flows/records.md", "README.md", "LICENSE"]) assert.ok(names.includes(p), p)
  assert.doesNotMatch(names, /node_modules|bin\/openboard|\.flows\/runs|spikes\/|(^|\/)\._/m)
  const extract = spawnSync("tar", ["-xzf", join(out, `openflow-${version}.tar.gz`), "-C", out], { encoding: "utf8" })
  assert.equal(extract.status, 0, extract.stderr)
  assert.doesNotMatch(`${extract.stdout}${extract.stderr}`, /LIBARCHIVE\.xattr|SCHILY\.xattr|Ignoring unknown extended header/i)
  assert.equal(refs(), before)
  rmSync(out, { recursive: true, force: true })
})

test("release.sh inits and runs doctor from a linked worktree, in that worktree's own temp project", { skip: !sandboxUsable() && "sandbox not usable" }, () => {
  const base = mkdtempSync(join(tmpdir(), "openflow-rel-wt-"))
  const repo = join(base, "repo")
  const wt = join(base, "wt")
  mkdirSync(repo)
  const git = (args: string[], cwd = repo) => spawnSync("git", args, { cwd, encoding: "utf8" })
  try {
    assert.equal(git(["init", "-q"]).status, 0, "git init")
    writeFileSync(join(repo, "README"), "x\n")
    assert.equal(git(["add", "README"]).status, 0)
    assert.equal(git(["-c", "user.email=t@example.invalid", "-c", "user.name=t", "commit", "-qm", "init"]).status, 0)
    const added = git(["worktree", "add", "--detach", wt, "HEAD"])
    assert.equal(added.status, 0, added.stderr)
    const proj = mkdtempSync(join(wt, "proj-"))
    const home = mkdtempSync(join(tmpdir(), "openflow-rel-home-"))
    const gitDir = execFileSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: wt, encoding: "utf8" }).trim()
    const r = spawnSync("bash", [join(ROOT, "scripts/release.sh"), "--smoke", join(built(), "flow-cli.js"), proj, home], {
      cwd: wt,
      encoding: "utf8",
      env: { ...process.env, TMPDIR: wt, GIT_DIR: gitDir, GIT_WORK_TREE: wt },
    })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.stdout, /doctor ok/)
    assert.doesNotMatch(r.stdout + r.stderr, /linked_worktree/)
  } finally {
    spawnSync("git", ["worktree", "remove", "--force", wt], { cwd: repo })
    rmSync(base, { recursive: true, force: true })
  }
})

test("a pushed tag publishes the archive that release.sh made, with the notes of its version", () => {
  const flow = parse(read(".github/workflows/release.yml"))
  assert.deepEqual(flow.on.push.tags, ["openflow-v*"])
  assert.deepEqual(flow.permissions, { contents: "write" })
  const steps = (flow.jobs.release.steps as { run?: string }[]).map((s) => s.run ?? "").join("\n")
  assert.match(steps, /scripts\/release\.sh/)
  assert.match(steps, /gh release create/)
  const version = JSON.parse(read("package.json")).version as string
  const notes = spawnSync("bash", [join(ROOT, "scripts/release-notes.sh"), version], { encoding: "utf8" })
  assert.equal(notes.status, 0, notes.stderr)
  assert.match(notes.stdout, /^### (Added|Changed|Fixed)$/m)
  assert.doesNotMatch(notes.stdout, /^## /m)
  assert.notEqual(spawnSync("bash", [join(ROOT, "scripts/release-notes.sh"), "9.9.9"]).status, 0)
})

test("the README and RELEASE.md give the commands of the installer", () => {
  const url = "curl -fsSL https://raw.githubusercontent.com/Herklos/OpenFlow/main/install.sh | bash"
  const readme = read("README.md")
  for (const command of [`${url}\n`, `${url} -s -- update`, `${url} -s -- repair`, `${url} -s -- uninstall`]) assert.ok(readme.includes(command), command)
  assert.match(read("docs/RELEASE.md"), /git push origin/)
})
