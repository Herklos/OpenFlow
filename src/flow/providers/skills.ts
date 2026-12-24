import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const DIRS = [".flows/skills", ".opencode/skills"]

/** The body of a skill, frontmatter removed. Undefined when neither place has it. */
export function skillText(root: string, name: string): string | undefined {
  if (!NAME.test(name) || name.includes("..")) throw new Error(`invalid skill name: ${JSON.stringify(name)}`)
  for (const dir of DIRS) {
    let text: string
    try { text = readFileSync(join(root, dir, name, "SKILL.md"), "utf8") }
    catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (code === "ENOENT" || code === "ENOTDIR") continue
      throw e
    }
    return text.replace(/^\uFEFF?---\r?\n([\s\S]*?\r?\n)?---[ \t]*(\r?\n|$)/, "").trim()
  }
}

export function listSkills(root: string): string[] {
  const names = new Set<string>()
  for (const dir of DIRS) {
    let entries: string[]
    try { entries = readdirSync(join(root, dir)) } catch { continue }
    for (const name of entries) {
      if (!NAME.test(name) || name.includes("..")) continue
      try { if (statSync(join(root, dir, name, "SKILL.md")).isFile()) names.add(name) } catch { /* not a skill */ }
    }
  }
  return [...names].sort()
}
