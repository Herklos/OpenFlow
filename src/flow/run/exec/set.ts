import { renderTemplate } from "../../def/index.ts"
import type { SetNode } from "../../types.ts"
import type { Scope } from "../scope.ts"
import { fail, messageOf, type Outcome } from "./outcome.ts"

export function runSet(node: SetNode, scope: Scope): Outcome {
  try {
    return { status: "succeeded", output: Object.fromEntries(Object.entries(node.values).map(([k, v]) => [k, renderTemplate(v, scope)])) }
  } catch (e) {
    return fail("template_failed", messageOf(e))
  }
}
