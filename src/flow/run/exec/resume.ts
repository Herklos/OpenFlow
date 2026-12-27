// What an agent is told when it goes on after an attempt that a cap stopped.
import type { AgentNode } from "../../types.ts"

/** Set on the job of an attempt that follows a stopped one. */
export type Resume = { doing?: string }

const where = (resume: Resume) => (resume.doing ? ` The last thing it did: ${resume.doing}` : "")

/** For the same session: the task and what was done are already in it. */
export function goOnText(resume: Resume, node: AgentNode, contract: (schema: NonNullable<AgentNode["output"]>) => string): string {
  const said = `You were stopped part way because the budget ran out. More has been granted now.${where(resume)}\nGo on from there and finish the task. What you were doing may be half done: check before you do it again.`
  return node.output ? `${said}\n\n${contract(node.output)}` : said
}

/** For a new session, after the whole prompt: it knows nothing of the attempt before. */
export const againText = (resume: Resume): string =>
  `## An earlier attempt\n\nAn earlier attempt at this was stopped part way because the budget ran out.${where(resume)}\nWhat it did may be half done: look at what is there before you do it again.`
