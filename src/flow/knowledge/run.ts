// The `search` node. The host runs it itself, at once.
import { renderTemplate } from "../def/index.ts"
import { fail, messageOf, type Outcome } from "../run/exec/outcome.ts"
import { textOf, type Scope } from "../run/scope.ts"
import type { FlowsConfig, Json, SearchNode } from "../types.ts"
import { searchKnowledge } from "./search.ts"
import { KnowledgeError } from "./sources.ts"

export function runSearch(root: string, config: FlowsConfig, node: SearchNode, scope: Scope): Outcome {
  try {
    const query = textOf(renderTemplate(node.query, scope, { text: true }))
    const found = searchKnowledge(root, config, { sources: node.in, query, limit: node.limit, maxChars: node.max_chars })
    return { status: "succeeded", output: found.passages as unknown as Json }
  } catch (error) {
    if (error instanceof KnowledgeError) return fail(error.code, error.message, false)
    return fail("search_failed", messageOf(error))
  }
}
