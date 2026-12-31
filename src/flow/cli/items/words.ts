// How `status`, `needs` and `run` word the items of a list.
import { itemLabel } from "../../run/items/label.ts"
import type { NodeState } from "../../types.ts"
import { oneLine } from "../common.ts"

export const itemCount = ({ done, total, skipped }: NonNullable<NodeState["items"]>): string => `${done}/${total} items${skipped ? `, ${skipped} skipped` : ""}`

export const logOf = (run: string, node: string, index?: number) => `openflow log ${run} ${node}${index === undefined ? "" : ` --index ${index}`}`

export const failedItem = ({ index, name, error }: NonNullable<NodeState["failed"]>[number]): string => `${itemLabel(index, name)} failed: ${oneLine(error.message, 200)}`

/** The items of a fan-out that failed, each with the command that shows why. */
export function failedItems(run: string, node: NodeState): string[] {
  const failed = node.failed ?? []
  const lines = failed.slice(0, 5).map((f) => `${failedItem(f)}  (${logOf(run, node.id, f.index)})`)
  return failed.length > 5 ? [...lines, `and ${failed.length - 5} more failed items`] : lines
}
