// stdin: {files, results}, in the same order. stdout: a count and the files per priority.
import { readFileSync } from "node:fs"

const { files, results } = JSON.parse(readFileSync(0, "utf8"))
const by = { high: [], medium: [], low: [] }
results.forEach((result, i) => by[result.priority]?.push(files[i]))
console.log(JSON.stringify({ total: files.length, high: by.high, medium: by.medium, low: by.low }))
