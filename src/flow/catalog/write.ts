// The `models:` block that `init --models` writes.
import { isMap } from "yaml"
import { edit, ensureMap, read, root } from "../../../apps/openflow/src/edit/model/doc.ts"
import type { Picked } from "./pick.ts"

const ROLES = ["builder", "reviewer", "writer"] as const
const BLOCK = /^models:[ \t]*(?:#.*)?\r?\n(?:[ \t]+.*(?:\r?\n|$))+|^models:.*(?:\r?\n|$)/m

const scalar = (ref: string) => (/^[\w./@-]+$/.test(ref) ? ref : JSON.stringify(ref))

function commented(why: string): string {
  return `# Not chosen: ${why}.\n# Fill these in from \`openflow models\`, then remove the #.\n# models:\n${ROLES.map((r) => `#   ${r}: provider/model\n`).join("")}`
}

/** For a config that is still the template: the whole block is replaced. */
export function templateModels(text: string, picked: Picked | undefined, why: string): string {
  const block = picked ? `models:\n${ROLES.map((r) => `  ${r}: ${scalar(picked[r].ref)}\n`).join("")}` : commented(why)
  return BLOCK.test(text) ? text.replace(BLOCK, () => block) : `${text}${text.endsWith("\n") ? "" : "\n"}${block}`
}

/** For a config someone edited: only the three roles change, comments and other names stay. */
export function editModels(text: string, picked: Picked): string {
  return edit(text, (doc) => {
    const found = root(doc).get("models", true)
    const map = isMap(found) ? found : ensureMap(doc, root(doc), "models")
    for (const role of ROLES) map.set(map.has(role) ? role : doc.createNode(role), picked[role].ref)
  })
}

export const hasModels = (text: string): boolean => !!read(text)?.models

const LEVEL = /^(?:# )?independence:.*$/m
const SAID = "# Set because one maker is signed in: `independent_of` accepts another model of it, never the same one.\n"

/** `independence: model`, over the template's commented line when there is one. */
export function withOneMaker(text: string): string {
  const current = /^independence:[ \t]*model\b/m
  if (current.test(text)) return text
  if (LEVEL.test(text)) return text.replace(LEVEL, "independence: model")
  return `${text}${text.endsWith("\n") ? "" : "\n"}${SAID}independence: model\n`
}
