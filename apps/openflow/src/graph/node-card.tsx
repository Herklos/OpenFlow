import { Pressable, View } from "react-native"
import { useTheme } from "../../../openboard/src/theme"
import type { FlowNode, NodeState } from "../../../../src/flow/types.ts"
import { plural } from "../model/format.ts"
import type { Box } from "../model/layout.ts"
import { nodeDetail, nodeTitle, TYPE_NAMES } from "../model/node-text.ts"
import { statusLook } from "../model/status.ts"
import { StatusText, toneColor } from "../ui/status"
import { T } from "../ui/text"
import { TypeIcon } from "./type-icon"

export function NodeCard({ node, state, box, selected, onSelect, onFocus }: {
  node: FlowNode
  state?: NodeState
  box: Box
  selected: boolean
  onSelect: () => void
  onFocus: () => void
}) {
  const { theme } = useTheme()
  const { colors } = theme
  const look = state ? statusLook(state.status) : null
  const tone = look ? colors[toneColor(look.tone)] : colors.borderStrong
  const items = state?.items
  const extra = [
    state && state.visit > 1 ? `visit ${state.visit}` : "",
    items ? `${items.done} of ${plural(items.total, "item")}${items.failed ? `, ${items.failed} failed` : ""}` : "",
    !items && node.for_each ? "for each item" : "",
  ].filter(Boolean).join(", ")
  const title = nodeTitle(node)
  const detail = nodeDetail(node, state?.model)
  const live = state?.status === "running" || state?.status === "waiting" || state?.status === "retrying"
  const quiet = state?.status === "pending" || state?.status === "skipped"
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, TYPE_NAMES[node.type], detail, look?.label, extra].filter(Boolean).join(", ")}
      aria-pressed={selected}
      onPress={onSelect}
      onFocus={onFocus}
      testID={`node-${node.id}`}
      style={{
        position: "absolute", left: box.x, top: box.y, width: box.width, height: box.height,
        flexDirection: "row", overflow: "hidden", borderRadius: theme.radius.banner,
        backgroundColor: quiet ? colors.bg : colors.surface1,
        borderWidth: 1, borderColor: selected ? colors.accent : live ? tone : colors.borderStrong,
        ...({ boxShadow: selected ? `0 0 0 2px ${colors.accent}` : theme.shadows.card, cursor: "pointer" } as object),
      }}
    >
      <View style={{ width: 4, backgroundColor: tone }} />
      <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 10, paddingVertical: 8, justifyContent: "space-between" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <TypeIcon type={node.type} color={colors.ink2} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <T step="row" weight="700" lines={1} color={quiet ? "ink2" : "ink"}>{title}</T>
          </View>
        </View>
        <T step="meta" color="ink3" mono={node.type === "agent" || node.type === "script"} lines={1}>{detail || TYPE_NAMES[node.type]}</T>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {state ? <StatusText status={state.status} /> : <T step="meta" color="ink2">{TYPE_NAMES[node.type]}</T>}
          <View style={{ flex: 1, minWidth: 0 }}><T step="meta" color="ink2" lines={1}>{extra}</T></View>
        </View>
      </View>
    </Pressable>
  )
}
