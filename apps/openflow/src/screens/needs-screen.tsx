import { View } from "react-native"
import { Card } from "../../../openboard/src/components/ui/card"
import { SkeletonCard } from "../../../openboard/src/components/ui/feedback/skeleton"
import { EmptyState } from "../../../openboard/src/components/ui/feedback/state"
import { Page } from "../../../openboard/src/components/ui/layout/page"
import { useTheme } from "../../../openboard/src/theme"
import { useFlow } from "../api/live.tsx"
import { ago, plural } from "../model/format.ts"
import { DecideForm } from "../ui/decide-form"
import { LoadError, TextLink } from "../ui/parts"
import { T } from "../ui/text"
import { useNow } from "../ui/use-now.ts"

export function NeedsScreen() {
  const { theme } = useTheme()
  const flow = useFlow()
  const now = useNow()
  return (
    <Page title="Needs me" width="narrow" subtitle={flow.needs.length ? `${plural(flow.needs.length, "request")} waiting, oldest first` : undefined}>
      <View style={{ gap: theme.space[3] }}>
        {flow.needsError ? <LoadError error={flow.needsError} /> : null}
        {flow.needsLoading && !flow.needs.length ? <SkeletonCard lines={3} /> : null}
        {!flow.needsLoading && !flow.needsError && !flow.needs.length ? <EmptyState title="Nothing is waiting for you" body="When a flow asks a person to decide, the question appears here." /> : null}
        {flow.needs.map((need) => (
          <Card key={`${need.run}/${need.node}/${need.index ?? ""}`} tone={need.request.kind === "interrupted" ? "warn" : undefined}>
            <View style={{ gap: theme.space[3] }}>
              <View style={{ gap: 2 }}>
                <T step="card" weight="700" level={2}>{need.node_title ?? need.node}{need.index === undefined ? "" : `, item ${need.index + 1}`}</T>
                <T step="meta" color="ink3">{need.title ?? need.flow}, waiting since {ago(need.request.since, now)}</T>
                {need.request.kind === "interrupted" ? <T step="meta" color="ink2">The host stopped while this node was running.</T> : null}
              </View>
              <DecideForm need={need} />
              <TextLink href={`/run?id=${encodeURIComponent(need.run)}&node=${encodeURIComponent(need.node)}`} step="meta">Open the run</TextLink>
            </View>
          </Card>
        ))}
      </View>
    </Page>
  )
}
