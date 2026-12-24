// stdin: a JSON list of tasks {id, depends_on?}. stdout: the same list, dependencies first.
// Uses scripts/graph.mjs (named here so that `openflow init --template` copies it).
import { readFileSync } from "node:fs"
import { order } from "./graph.mjs"

try {
  const tasks = JSON.parse(readFileSync(0, "utf8"))
  if (!Array.isArray(tasks)) throw new Error("the task list is not a JSON list")
  const sorted = order(tasks, (task) => task.id, (task) => task.depends_on ?? [])
  console.log(JSON.stringify(sorted.map((task) => ({ ...task, depends_on: task.depends_on ?? [] }))))
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
