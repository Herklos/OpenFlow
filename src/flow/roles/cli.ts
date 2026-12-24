// `openflow roles [name]`.
import { CliError, oneLine, parse, projectConfig, projectRoot, USAGE, type Command } from "../cli/common.ts"
import { didYouMean } from "../def/check.ts"
import { roleFile } from "./load.ts"
import { roleRows } from "./list.ts"

export const roles: Command = (context, argv) => {
  const [name] = parse(argv, {}, 0, 1, USAGE.roles).args
  const root = projectRoot(context.cwd)
  const all = roleRows(root, projectConfig(root))
  if (name === undefined) {
    if (!all.length) {
      context.out("no roles in .flows/roles/")
      context.out("A role is a file there, such as editor.md: settings between two --- lines, then how to work. A node says `role: editor`.")
      return 0
    }
    for (const { row } of all) {
      const broken = row.problems.some((p) => p.severity === "error")
      context.out(`${row.name.padEnd(20)} ${broken ? "broken: see openflow roles " + row.name : oneLine(row.title)}`)
      const used = row.used_by.map((u) => `${u.flow}.${u.node}`).join(", ")
      context.out(`${" ".repeat(21)}${used ? `used by ${used}` : "not used"}`)
    }
    return 0
  }
  const found = all.find((one) => one.row.name === name)
  if (!found) throw new CliError(`no role "${name}"${didYouMean(name, all.map((one) => one.row.name))}: openflow roles lists them`)
  const { row, role } = found
  context.out(`${row.name}  ${row.title}  (${roleFile(row.name)})`)
  for (const [key, value] of Object.entries(role.settings)) context.out(`  ${key.padEnd(16)} ${typeof value === "string" ? value : Array.isArray(value) && value.every((v) => typeof v === "string") ? value.join(", ") : JSON.stringify(value)}`)
  context.out(`  used by          ${row.used_by.map((u) => `${u.flow}.${u.node}`).join(", ") || "no flow"}`)
  for (const p of row.problems) context.out(`  ${p.severity.padEnd(16)} ${p.path ? `${p.path}: ` : ""}${p.message}`)
  if (role.body) context.out(`\n${role.body}`)
  return row.problems.some((p) => p.severity === "error") ? 1 : 0
}
