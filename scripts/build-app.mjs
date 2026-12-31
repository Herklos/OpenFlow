import { createHash } from "node:crypto"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
// `shared` lists directories outside the app that it imports, so a change there rebuilds it.
const APPS = {
  openboard: { dir: join(root, "apps", "openboard"), cache: join(root, "dist", "expo-app.json"), shared: ["packages/api/src"] },
  openflow: { dir: join(root, "apps", "openflow"), cache: join(root, "dist", "flow-app.json"), shared: ["packages/api/src", "apps/openboard/src", "apps/openboard/metro.config.js", "src/flow/types.ts", "src/flow/run/fold.ts", "src/flow/web/contract.ts", "src/flow/down/words.ts"] },
}

const TEXT = new Set(["html", "js", "mjs", "css", "json", "map", "svg", "txt", "webmanifest"])
const TYPES = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  map: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  txt: "text/plain; charset=utf-8",
  webmanifest: "application/manifest+json",
  wasm: "application/wasm",
}

const atomic = (path, bytes) => {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, bytes)
  renameSync(tmp, path)
}

const addTree = (files, abs, rel) => {
  if (!existsSync(abs)) return
  if (statSync(abs).isDirectory()) {
    for (const name of readdirSync(abs)) addTree(files, join(abs, name), rel ? `${rel}/${name}` : name)
    return
  }
  files.push({ rel, abs })
}

const inputFiles = (app) => {
  const files = []
  for (const name of ["package.json", "app.json", "tsconfig.json", "metro.config.js"]) addTree(files, join(app.dir, name), name)
  addTree(files, join(app.dir, "src"), "src")
  addTree(files, join(app.dir, "assets"), "assets")
  addTree(files, join(app.dir, "public"), "public")
  for (const path of app.shared) addTree(files, join(root, path), path)
  addTree(files, join(root, "package-lock.json"), "package-lock.json")
  addTree(files, fileURLToPath(import.meta.url), "scripts/build-app.mjs")
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
  return files
}

const hashInputs = (app) => {
  const hash = createHash("sha256")
  for (const file of inputFiles(app)) {
    hash.update(file.rel)
    hash.update("\0")
    hash.update(readFileSync(file.abs))
    hash.update("\0")
  }
  return hash.digest("hex")
}

const walkOut = (dir, rel, files) => {
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue
    const abs = join(dir, name)
    const next = rel ? `${rel}/${name}` : name
    if (statSync(abs).isDirectory()) walkOut(abs, next, files)
    else files.push({ rel: next, abs })
  }
}

const tagBodies = (html, tag) => {
  const found = []
  const re = new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, "gi")
  for (const match of html.matchAll(re)) {
    if (tag === "script" && /\bsrc\s*=/i.test(match[1])) continue
    found.push(match[2])
  }
  return found
}

const sha = (body) => `'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`

const pack = (tmpOut, inputHash) => {
  const files = []
  walkOut(tmpOut, "", files)
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
  const assets = {}
  const scriptHashes = new Set()
  const styleHashes = new Set()
  for (const file of files) {
    const ext = file.rel.includes(".") ? file.rel.slice(file.rel.lastIndexOf(".") + 1).toLowerCase() : ""
    const bytes = readFileSync(file.abs)
    const text = TEXT.has(ext)
    if (ext === "html") {
      const html = bytes.toString("utf8")
      for (const body of tagBodies(html, "script")) scriptHashes.add(sha(body))
      for (const body of tagBodies(html, "style")) styleHashes.add(sha(body))
    }
    assets[`/${file.rel}`] = {
      type: TYPES[ext] ?? "application/octet-stream",
      encoding: text ? "utf8" : "base64",
      body: text ? bytes.toString("utf8") : bytes.toString("base64"),
    }
  }
  return JSON.stringify({
    inputHash,
    csp: { scriptHashes: [...scriptHashes].sort(), styleHashes: [...styleHashes].sort() },
    assets,
  })
}

const expoBin = (app) => {
  const local = join(app.dir, "node_modules", ".bin", "expo")
  if (existsSync(local)) return local
  return join(root, "node_modules", ".bin", "expo")
}

export function buildExpoApp(outFile, opts = {}) {
  const name = opts.app ?? "openboard"
  if (!Object.hasOwn(APPS, name)) throw new Error(`unknown app: ${name}`)
  const app = APPS[name]
  const cacheFile = app.cache
  const dest = resolve(outFile ?? cacheFile)
  const inputHash = hashInputs(app)
  const force = opts.force === true
  if (!force && existsSync(cacheFile)) {
    const cached = readFileSync(cacheFile)
    try {
      const parsed = JSON.parse(cached.toString("utf8"))
      if (parsed && parsed.inputHash === inputHash) {
        if (dest !== cacheFile) atomic(dest, cached)
        return dest
      }
    } catch {}
  }
  const tmpOut = mkdtempSync(join(tmpdir(), `${name}-expo-`))
  try {
    const run = spawnSync(expoBin(app), ["export", "--platform", "web", "--output-dir", tmpOut], {
      cwd: app.dir,
      env: { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1" },
      stdio: "inherit",
    })
    if (run.error) throw run.error
    if (run.status !== 0) throw new Error(`expo export failed (${run.status})`)
    const bytes = Buffer.from(pack(tmpOut, inputHash))
    atomic(dest, bytes)
    if (dest !== cacheFile) atomic(cacheFile, bytes)
    return dest
  } finally {
    rmSync(tmpOut, { recursive: true, force: true })
  }
}

const invoked = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (invoked) {
  const args = process.argv.slice(2)
  const out = args.find((arg) => !arg.startsWith("--"))
  const picked = args.find((arg) => arg.startsWith("--app="))?.slice("--app=".length)
  buildExpoApp(out, { force: args.includes("--force"), app: picked })
}
