import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { TestContext } from "node:test"
import type { AgentRequest, FlowsConfig } from "../../../src/flow/types.ts"

export function tempRoot(t: TestContext, files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "openflow-prov-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

export const request = (root: string, over: Partial<AgentRequest> = {}): AgentRequest => ({
  run: "r-20260101-000000-abcd", node: "build", visit: 1, attempt: 1, title: "t", cwd: root, root,
  prompt: "hello", env: {}, options: {}, isolated: false, ...over,
})

export const flows = (providers: FlowsConfig["providers"]): FlowsConfig => ({
  version: 1, max_runs: 1, max_executions: 1, providers, families: [], runs: { keep_days: 1 },
  sandbox: { network: "allow", env_allow: [], deny_read: [], allow_read: [] }, web: {},
})

export const never = new AbortController().signal
