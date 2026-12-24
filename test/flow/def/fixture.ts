import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { FlowsConfig, LoadedFlow } from "../../../src/flow/types.ts"
import { loadConfig, parseFlow } from "../../../src/flow/def/index.ts"

export function project(files: Record<string, string> = {}): { root: string; config: FlowsConfig } {
  const root = mkdtempSync(join(tmpdir(), "openflow-def-"))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, ".flows", path)), { recursive: true })
    writeFileSync(join(root, ".flows", path), content)
  }
  return { root, config: loadConfig(root).config }
}

export const parse = (source: string, files: Record<string, string> = {}, flowNames?: string[]): LoadedFlow =>
  parseFlow(source, "demo", { ...project(files), flowNames })

export const errors = (flow: LoadedFlow): string[] => flow.problems.filter((p) => p.severity === "error").map((p) => `${p.path}: ${p.message}`)
