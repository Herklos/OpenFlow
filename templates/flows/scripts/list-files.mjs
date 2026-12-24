// Prints a JSON list of at most <limit> files that git tracks under <folder>.
import { execFileSync } from "node:child_process"

const [folder = ".", limit = "20"] = process.argv.slice(2)
const out = execFileSync("git", ["ls-files", "-z", "--", folder], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
const files = out.split("\0").filter((file) => file && !file.startsWith(".flows/"))
console.log(JSON.stringify(files.slice(0, Number(limit))))
