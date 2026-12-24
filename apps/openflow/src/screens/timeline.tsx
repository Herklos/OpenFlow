import { useEffect, useRef, useState } from "react"
import { Pressable, ScrollView, View } from "react-native"
import { SkeletonText } from "../../../openboard/src/components/ui/feedback/skeleton"
import { useTheme } from "../../../openboard/src/theme"
import type { FlowEvent } from "../../../../src/flow/types.ts"
import type { EventsPayload } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { describeEvent, mergeEvents } from "../model/timeline.ts"
import { LoadError } from "../ui/parts"
import { T } from "../ui/text"

export function Timeline({ run, revision, onSelect }: { run: string; revision: string; onSelect: (node: string) => void }) {
  const { theme } = useTheme()
  const { client } = useFlow()
  const [events, setEvents] = useState<FlowEvent[] | null>(null)
  const [error, setError] = useState<ApiError>()
  const have = useRef<FlowEvent[]>([])
  useEffect(() => {
    let stopped = false
    const after = have.current[have.current.length - 1]?.seq
    client.get<EventsPayload>(`/runs/${encodeURIComponent(run)}/events${after === undefined ? "" : `?after=${after}`}`).then(
      (data) => {
        if (stopped) return
        have.current = mergeEvents(have.current, data.events)
        setEvents(have.current)
        setError(undefined)
      },
      (failure: ApiError) => { if (!stopped) setError(failure) },
    )
    return () => { stopped = true }
  }, [client, run, revision])
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: theme.space[4] }}>
      {error ? <LoadError error={error} /> : null}
      {!events && !error ? <SkeletonText lines={5} /> : null}
      <View role="list" accessibilityLabel="Events, oldest first">
        {events?.map((event) => {
          const item = describeEvent(event)
          const body = (
            <View style={{ flexDirection: "row", gap: theme.space[3], paddingVertical: 6 }}>
              <View style={{ width: 64 }}><T step="meta" color="ink3">{new Date(item.ts).toLocaleTimeString([], { hour12: false })}</T></View>
              <View style={{ flex: 1, minWidth: 0 }}><T step="row">{item.text}</T></View>
            </View>
          )
          return (
            <View role="listitem" key={item.seq} style={{ borderBottomWidth: 1, borderColor: theme.colors.border }}>
              {item.node ? <Pressable accessibilityRole="button" onPress={() => onSelect(item.node!)}>{body}</Pressable> : body}
            </View>
          )
        })}
      </View>
    </ScrollView>
  )
}
