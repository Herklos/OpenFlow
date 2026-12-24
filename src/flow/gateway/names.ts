export const matches = (pattern: string, name: string): boolean =>
  new RegExp(`^${pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(name)

/** `<connection>_<tool>`, in the letters and length that model providers accept. */
export function toolName(connection: string, tool: string, taken: ReadonlySet<string>): string {
  const base = `${connection}_${tool}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 60)
  let name = base
  for (let n = 2; taken.has(name); n++) name = `${base}_${n}`
  return name
}
