// What can be counted about a change, for the person who decides on the merge. No model, and no judgement.
// Prints JSON about the difference between $BASE and $COMMIT: `commit`, `base` (where the work left it), `files`, `added`, `removed`, `tests` (how many
// tests the changed test files had and have), `skipped` (lines that switch a test off), `dependencies` (package files),
// `sensitive` (files under $SENSITIVE, one git path pattern on each line, such as src/billing/** or *.sql) and `text`,
// the same in words. With the argument `tests` it prints only the test files added or changed, for unfixed.sh.
// Tests are found by the usual names and words of the common languages. It is a count and no proof: a test can be
// emptied without being removed.
import { execFileSync, spawnSync } from "node:child_process"

const git = (...args) => execFileSync("git", ["-c", "core.quotePath=false", ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
const { BASE, COMMIT = "HEAD", SENSITIVE = "" } = process.env
const from = git("merge-base", BASE, COMMIT).trim()
const range = [from, git("rev-parse", "--verify", `${COMMIT}^{commit}`).trim()]
const EXCEPT = [":(top,exclude).board/log", ":(top,exclude).flows/records"]
const list = (...args) => git("diff", "-z", "--no-renames", ...args).split("\0").filter(Boolean)

const TEST_FILE = /(^|\/)(tests?|__tests__|specs?)\/|(^|\/)(test_[^/]*|[^/]*[._-](test|spec)s?)\.[^/.]+$|(Test|Tests|Spec)\.(java|kt|cs|scala|swift|php)$/
// A text is one only where tests lie, as what a test compares with: a folder `specs` may hold documents.
const isTest = (file) => TEST_FILE.test(file) && (!/\.(mdx?|txt|rst|adoc)$/i.test(file) || /(^|\/)(tests?|__tests__|spec)\//.test(file))
const PACKAGES = /(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|deno\.(json|lock)|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|uv\.lock|Pipfile(\.lock)?|setup\.(py|cfg)|go\.(mod|sum)|Cargo\.(toml|lock)|Gemfile(\.lock)?|composer\.(json|lock)|pom\.xml|build\.gradle(\.kts)?|Package\.(swift|resolved)|[^/]*\.csproj)$/
const TEST = /^\s*(?:(?:test|it)(?:\.\w+)*\s*\(|(?:async\s+)?def test_|func Test\w*\s*\(|#\[(?:\w+::)?test\]|@(?:Test|ParameterizedTest)\b|\[(?:Fact|Theory|Test|TestMethod)\])/gm
const OFF = /\b(?:test|it|describe)\.(?:skip|only|todo)\b|\bx(?:it|describe|test)\s*\(|\bskip:\s*(?:true|["'`])|@(?:pytest\.mark\.(?:skip|xfail)|unittest\.skip|Disabled|Ignore)|\bt\.Skip\w*\(|#\[ignore/

if (process.argv[2] === "tests") {
  process.stdout.write(list("--name-only", "--diff-filter=AM", ...range).filter(isTest).map((file) => `${file}\0`).join(""))
  process.exit(0)
}

const files = list("--name-only", ...range, "--", ":/", ...EXCEPT)
let added = 0
let removed = 0
for (const line of list("--numstat", ...range, "--", ":/", ...EXCEPT)) {
  const [plus, minus] = line.split("\t")
  added += Number(plus) || 0
  removed += Number(minus) || 0
}
const tested = files.filter(isTest)
const at = (commit, file) => { const r = spawnSync("git", ["show", `${commit}:${file}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }); return r.status === 0 ? r.stdout : "" }
const count = (commit) => tested.reduce((sum, file) => sum + (at(commit, file).match(TEST)?.length ?? 0), 0)
const tests = { before: count(range[0]), after: count(range[1]) }
const skipped = tested.flatMap((file) => {
  const lines = git("diff", "-U0", "--no-renames", "--no-color", "--no-ext-diff", ...range, "--", `:(top,literal)${file}`).split("\n")
  const off = lines.filter((line) => line.startsWith("+") && !line.startsWith("+++") && OFF.test(line)).length
  const on = lines.filter((line) => line.startsWith("-") && !line.startsWith("---") && OFF.test(line)).length
  return off > on ? [file] : []
})
const dependencies = files.filter((file) => PACKAGES.test(file))
const patterns = SENSITIVE.split("\n").map((line) => line.trim()).filter(Boolean)
const sensitive = patterns.length ? list("--name-only", ...range, "--", ...patterns.map((p) => `:(top,glob)${p}`)) : []

const some = (names) => names.slice(0, 5).join(", ") + (names.length > 5 ? ` and ${names.length - 5} more` : "")
const fewer = tests.before - tests.after
const text = [
  `${files.length} ${files.length === 1 ? "file" : "files"}, ${added} lines added and ${removed} removed.`,
  !tested.length ? "No test file was changed." : fewer > 0 ? `**${fewer} fewer tests** in the changed test files (${tests.before} before, ${tests.after} now).` : `Tests in the changed test files: ${tests.before} before, ${tests.after} now.`,
  skipped.length ? `**Tests switched off** in ${some(skipped)}.` : "",
  dependencies.length ? `**Package files changed:** ${some(dependencies)}.` : "",
  sensitive.length ? `**Sensitive files changed:** ${some(sensitive)}.` : "",
].filter(Boolean).join("\n")
console.log(JSON.stringify({ commit: range[1], base: range[0], files: files.length, added, removed, tests, skipped, dependencies, sensitive, text }))
