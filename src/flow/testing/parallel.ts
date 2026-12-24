// The test files of one command shared out between processes: the engine is busy on one core at a time.
import { spawn } from "node:child_process"
import { statSync } from "node:fs"
import { availableParallelism } from "node:os"
import { join } from "node:path"
import { testDir, type FlowResult } from "./index.ts"

/** Set for a child: the flows it is to test. */
export const SHARE = "OPENFLOW_TEST_SHARE"
/** Below this, starting processes costs more than it saves. */
const WORTH = 6

/** The biggest files first, each to the lightest share: size stands for the number of cases. */
function shares(root: string, flows: string[], count: number): string[][] {
  const out = Array.from({ length: count }, () => ({ load: 0, flows: [] as string[] }))
  for (const [flow, size] of flows.map((f): [string, number] => [f, statSync(join(testDir(root), `${f}.yaml`)).size]).sort((a, b) => b[1] - a[1])) {
    const least = out.reduce((a, b) => (b.load < a.load ? b : a))
    least.load += size
    least.flows.push(flow)
  }
  return out.map((share) => share.flows)
}

function child(root: string, flows: string[]): Promise<FlowResult[]> {
  return new Promise((resolve, reject) => {
    const run = spawn(process.execPath, [...process.execArgv, process.argv[1]!, "test", "--json"], { cwd: root, env: { ...process.env, [SHARE]: flows.join(",") }, stdio: ["ignore", "pipe", "pipe"] })
    let out = ""
    let err = ""
    run.stdout.setEncoding("utf8").on("data", (text) => (out += text))
    run.stderr.setEncoding("utf8").on("data", (text) => (err += text))
    run.on("error", reject)
    run.on("close", (code) => {
      try {
        resolve((JSON.parse(out) as { flows: FlowResult[] }).flows)
      } catch {
        reject(new Error(`a test process ended with ${code ?? "a signal"} and no result: ${err.trim().split("\n").at(-1) ?? ""}`))
      }
    })
  })
}

/** The results in the order of `flows`, or `undefined` when one process is the better way. */
export async function testInParallel(root: string, flows: string[]): Promise<FlowResult[] | undefined> {
  const count = Math.min(availableParallelism(), flows.length)
  if (count < 2 || flows.length < WORTH || process.env[SHARE] !== undefined) return
  const results = (await Promise.all(shares(root, flows, count).map((share) => child(root, share)))).flat()
  return flows.flatMap((flow) => results.filter((result) => result.flow === flow))
}
