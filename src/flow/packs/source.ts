// Where a pack comes from: built into openflow, a folder, or a git repository.
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { isAbsolute, join, relative, resolve } from "node:path"
import { didYouMean } from "../def/check.ts"
import { PACK_NAME, PackError, readPack, type Pack } from "./manifest.ts"

export type Source = { type: "builtin" | "folder" | "git"; location: string }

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
  if (SCHEME.test(spec) || SCP.test(spec) || spec.includes("::")) return { type: "git", location: checkAddress(spec) }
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

function clone(address: string): Pack {
  const temp = mkdtempSync(join(tmpdir(), "openflow-pack-"))
  try {
    const dir = join(temp, "pack")
    try {
      execFileSync("git", ["-c", "core.hooksPath=/dev/null", "clone", "--quiet", "--depth", "1", "--no-recurse-submodules", "--template=", "--", checkAddress(address), dir], {
        stdio: ["ignore", "ignore", "pipe"],
        timeout: 120_000,
        env: { ...process.env, GIT_ALLOW_PROTOCOL: "https:ssh:file", GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1" },
      })
    } catch (error) {
      const said = String((error as { stderr?: Buffer }).stderr ?? "").trim() || (error as Error).message
      throw new PackError(`cannot clone ${address}: ${said}\ncheck the address and that \`git clone\` of it works here`)
    }
    return readPack(dir)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

export function fetchPack(source: Source, packs: string, root: string): Pack {
  if (source.type === "git") return clone(source.location)
  if (source.type === "builtin") {
    if (!builtinNames(packs).includes(source.location)) throw new PackError(`this openflow has no built-in pack "${source.location}"`)
    return readPack(join(packs, source.location))
  }
  const dir = resolve(root, source.location)
  if (!existsSync(dir)) throw new PackError(`the folder ${source.location} is gone`)
  return readPack(dir)
}
