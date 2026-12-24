// `digest`: what the next digest would say. It sends nothing and marks nothing as told.
import { buildDigest } from "../../ops/digest.ts"
import { clean, parse, projectConfig, projectRoot, USAGE, whole, type Command } from "../common.ts"

export const digest: Command = (context, argv) => {
  const args = parse(argv, { days: "string", json: "boolean" }, 0, 0, USAGE.digest)
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const now = new Date()
  const days = whole(args.text("days"), "--days") ?? 1
  const found = buildDigest(root, new Date(now.getTime() - days * 86_400_000).toISOString(), now)
  if (args.flag("json")) context.out(JSON.stringify(found ?? null))
  else {
    context.out(found ? clean(found.text) : "nothing to say: nothing waits, failed or was spent")
    if (!(config.notify ?? []).some((t) => t.on.includes("digest"))) context.out('\nto get this every morning, add to .flows/config.yaml:\n  notify:\n    - { on: [digest], at: "08:00", command: [your-command] }')
  }
  return 0
}
