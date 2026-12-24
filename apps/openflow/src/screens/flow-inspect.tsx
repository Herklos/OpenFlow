import type { FlowDef, Problem } from "../../../../src/flow/types.ts"
import type { Selection } from "../graph/contract.ts"
import { nodeDetail, nodeTitle, TYPE_NAMES } from "../model/node-text.ts"
import { Problems } from "../ui/banner"
import { Code, Text } from "../ui/text"

export const selectionTitle = (def: FlowDef, selected: Selection): string => {
  if (selected?.kind === "node") { const node = def.nodes.find((n) => n.id === selected.id); return node ? nodeTitle(node) : "" }
  const edge = def.edges.find((e) => e.id === selected?.id)
  return edge ? `${edge.from} to ${edge.to}` : ""
}

/** What a stop or a track is defined to do, read only. */
export function FlowInspect({ def, selected, problems }: { def: FlowDef; selected: Selection; problems: Problem[] }) {
  if (selected?.kind === "node") {
    const node = def.nodes.find((n) => n.id === selected.id)
    if (!node) return null
    const text = node.type === "agent" || node.type === "human" ? node.prompt : node.type === "script" ? node.run ?? node.file ?? "" : ""
    return (
      <div className="of-panel-body">
        <Text size={13} tone="ink2">{TYPE_NAMES[node.type]}{node.type === "human" || node.type === "script" ? "" : `, ${nodeDetail(node)}`}</Text>
        {node.description ? <Text size={13}>{node.description}</Text> : null}
        {node.type === "human" && (node.assignee || node.due) ? (
          <dl className="of-facts">
            {node.assignee ? <div><dt>For</dt><dd className="mono">{node.assignee}</dd></div> : null}
            {node.due ? <div><dt>Due</dt><dd className="mono">{node.due}</dd></div> : null}
            {node.on_due ? <div><dt>Then</dt><dd>{node.options.find((o) => o.id === node.on_due)?.label ?? node.on_due} is chosen by itself</dd></div> : null}
          </dl>
        ) : null}
        <Problems problems={problems} />
        {text ? <Code label={node.type === "script" ? "Command" : "Prompt"} max={420}>{text}</Code> : null}
      </div>
    )
  }
  const edge = def.edges.find((e) => e.id === selected?.id)
  if (!edge) return null
  return (
    <div className="of-panel-body">
      <dl className="of-facts">
        <div><dt>Taken</dt><dd>{edge.on === "success" ? "After success" : edge.on === "failure" ? "After a failure" : edge.on === "always" ? "Always" : "When the loop is used up"}</dd></div>
        {edge.when ? <div><dt>Only when</dt><dd className="mono">{edge.when}</dd></div> : null}
        {edge.loop ? <div><dt>Loop</dt><dd>At most {edge.loop.max} times</dd></div> : null}
      </dl>
      <Problems problems={problems} />
    </div>
  )
}
