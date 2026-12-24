import { Link } from "expo-router"
import { Pressable, View } from "react-native"
import { useTheme } from "../../../openboard/src/theme"
import type { RunSummary } from "../../../../src/flow/web/contract.ts"
import { ago, elapsed, plural } from "../model/format.ts"
import { StatusText } from "./status"
import { T } from "./text"

export function RunRow({ run, now, showFlow = true }: { run: RunSummary; now: number; showFlow?: boolean }) {
  const { theme } = useTheme()
  const title = run.title ?? (showFlow ? run.flow : run.id)
  const facts = [
    showFlow && run.title ? run.flow : "",
    run.active.length ? `at ${run.active.join(", ")}` : "",
    run.error ? `${run.error.node ? `${run.error.node}: ` : ""}${run.error.message}` : "",
    run.nodes.succeeded ? `${plural(run.nodes.succeeded, "node")} done` : "",
  ].filter(Boolean)
  return (
    <Link href={`/run?id=${encodeURIComponent(run.id)}`} asChild>
      <Pressable accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: theme.space[3], paddingVertical: theme.space[3], paddingHorizontal: theme.space[4], borderBottomWidth: 1, borderColor: theme.colors.border }}>
        <View style={{ width: 104 }}><StatusText status={run.status} step="row" /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T step="row" weight="600" lines={1}>{title}</T>
          {facts.length ? <T step="meta" color="ink3" lines={1}>{facts.join(", ")}</T> : null}
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <T step="meta" color="ink2">{ago(run.created_at, now)}</T>
          <T step="meta" color="ink3">{run.started_at ? elapsed(run.started_at, run.ended_at, now) : ""}</T>
        </View>
      </Pressable>
    </Link>
  )
}
