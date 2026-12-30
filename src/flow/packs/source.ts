// Where a pack comes from: built into openflow, a folder, or a git repository.
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { isAbsolute, join, relative, resolve } from "node:path"
import { didYouMean } from "../def/check.ts"
import { PACK_NAME, PackError, readPack, type Pack } from "./manifest.ts"

export type Source = { type: "builtin" | "folder" | "git"; location: string; /** With `git`: the tag, branch or commit it is taken from. Without one, whatever the repository has now. */ ref?: string }

const SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i
/** `user@host:path`, the short form of ssh. */
const SCP = /^[A-Za-z0-9_][A-Za-z0-9_.-]*@[A-Za-z0-9_][A-Za-z0-9_.-]*:(?!:)/

export function builtinNames(packs: string): string[] {
  return listDirs(packs).filter((name) => existsSync(join(packs, name, "pack.yaml")))
}

function listDirs(dir: string): string[] {
  try {
    return readdirSync(dir).filter((name) => PACK_NAME.test(name)).sort()
  } catch {
    return []
  }
}

/** A folder is kept relative to the project when it is inside it, so that the lock works on other machines. */
export function sourceOf(spec: string, packs: string, root: string, cwd: string): Source {
  if (spec.startsWith("-")) throw new PackError(`a pack cannot start with "-": ${spec}`)
  if (builtinNames(packs).includes(spec)) return { type: "builtin", location: spec }
  if (SCHEME.test(spec) || SCP.test(spec) || spec.includes("::")) return gitSource(spec)
  const dir = resolve(cwd, spec)
  if (existsSync(dir) && statSync(dir).isDirectory()) {
    const inside = relative(root, dir)
    return { type: "folder", location: inside && !inside.startsWith("..") && !isAbsolute(inside) ? inside : dir }
  }
  throw new PackError(`no pack "${spec}"${didYouMean(spec, builtinNames(packs))}: give a built-in name (openflow packs), a folder or a git address`)
}

export function checkAddress(address: string): string {
  const scheme = SCHEME.exec(address)?.[1]?.toLowerCase()
  const short = !scheme && SCP.test(address)
  if (address.startsWith("-") || !(short || scheme === "https" || scheme === "ssh" || scheme === "file")) {
    throw new PackError(`only https, ssh and file git addresses are taken, not ${address}`)
  }
  if (scheme === "https" && new URL(address).username + new URL(address).password) {
    throw new PackError("do not put a user or token in the address, it would be kept in .flows/packs.lock: set up a git credential helper")
  }
  return address
}

/** A tag, a branch or a whole commit, as git takes one. */
const REF = /^[A-Za-z0-9](?:[A-Za-z0-9._/-]*[A-Za-z0-9_-])?$/

export function checkRef(ref: string): string {
  if (ref.length > 200 || !REF.test(ref) || ref.includes("..")) throw new PackError(`not a tag, branch or commit: ${ref}`)
  return ref
}

function gitSource(spec: string): Source {
  const at = spec.indexOf("#")
  if (at < 0) return { type: "git", location: checkAddress(spec) }
  return { type: "git", location: checkAddress(spec.slice(0, at)), ref: checkRef(spec.slice(at + 1)) }
}

/** Only that one commit is fetched, and the pack says which. */
function clone(address: string, ref?: string): Pack {
  const dir = mkdtempSync(join(tmpdir(), "openflow-pack-"))
  const git = (...args: string[]) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd: dir,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 120_000,
    env: { ...process.env, GIT_ALLOW_PROTOCOL: "https:ssh:file", GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1" },
  }).toString("utf8")
  try {
    checkAddress(address)
    if (ref !== undefined) checkRef(ref)
    let commit: string
    try {
      git("init", "--quiet", "--template=")
      git("fetch", "--quiet", "--depth", "1", "--no-tags", "--no-recurse-submodules", "--", address, ref ?? "HEAD")
      git("checkout", "--quiet", "--detach", "FETCH_HEAD")
      commit = git("rev-parse", "HEAD").trim()
    } catch (error) {
      const said = String((error as { stderr?: Buffer }).stderr ?? "").trim() || (error as Error).message
      const next = ref === undefined ? "check the address and that `git clone` of it works here" : `check the address, and that it has a tag, branch or commit "${ref}" (a commit with all its digits)`
      throw new PackError(`cannot fetch ${address}: ${said}\n${next}`)
    }
    return { ...readPack(dir), commit }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function fetchPack(source: Source, packs: string, root: string): Pack {
  if (source.type === "git") return clone(source.location, source.ref)
  if (source.type === "builtin") {
    if (!builtinNames(packs).includes(source.location)) throw new PackError(`this openflow has no built-in pack "${source.location}"`)
    return readPack(join(packs, source.location))
  }
  const dir = resolve(root, source.location)
  if (!existsSync(dir)) throw new PackError(`the folder ${source.location} is gone`)
  return readPack(dir)
}
