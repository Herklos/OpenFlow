// `search --in <source>`: what a flow would find in the knowledge of the project.
import { updateIndex } from "../../knowledge/index.ts"
import { LIMIT, searchKnowledge, sourceOf } from "../../knowledge/search.ts"
import { oneLine, projectConfig, type Context } from "../common.ts"

type Asked = { sources: string[]; query: string; limit?: number; rebuild: boolean; json: boolean }

/** Without words it only brings the indexes up to date and says what they hold. */
export function knowledge(context: Context, root: string, asked: Asked): number {
  const config = projectConfig(root)
  if (!asked.query) {
    for (const name of asked.sources) {
      const index = updateIndex(root, name, sourceOf(config, name), asked.rebuild)
      for (const warning of index.skipped) context.err(warning)
      context.out(`${name}: ${index.documents} documents, ${index.passages.length} passages; ${index.changed} read again, ${index.removed} gone`)
    }
    return 0
  }
  if (asked.rebuild) for (const name of asked.sources) updateIndex(root, name, sourceOf(config, name), true)
  const found = searchKnowledge(root, config, { sources: asked.sources, query: asked.query, limit: asked.limit ?? LIMIT })
  for (const warning of found.warnings) context.err(warning)
  if (asked.json) context.out(JSON.stringify(found.passages, null, 2))
  else {
    for (const p of found.passages) context.out(`${p.address}${p.title ? `  (${oneLine(p.title, 80)})` : ""}\n  ${oneLine(p.text, 160)}`)
    if (!found.passages.length) context.out(`no passage has "${oneLine(asked.query, 60)}": words are matched, not meanings, so try the words the text would use`)
  }
  return 0
}
