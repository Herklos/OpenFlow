import { useEffect, useState } from "react"
import { ScrollView, View } from "react-native"
import { Button } from "../../../openboard/src/components/ui/button"
import { Textarea } from "../../../openboard/src/components/ui/form/input"
import { useTheme } from "../../../openboard/src/theme"
import type { Problem } from "../../../../src/flow/types.ts"
import type { FlowPayload, SaveFlowBody, ValidateBody, ValidatePayload } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { plural } from "../model/format.ts"
import { dim, Notice, Problems, Row } from "../ui/parts"
import { T } from "../ui/text"

export type Draft = { source: string; base: string; original: string }

export function YamlTab({ name, payload, draft, setDraft }: { name: string; payload: FlowPayload; draft: Draft | null; setDraft: (draft: Draft | null) => void }) {
  const { theme } = useTheme()
  const flow = useFlow()
  const [checked, setChecked] = useState<{ source: string; problems: Problem[] } | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState("")
  const [conflict, setConflict] = useState(false)
  const current = draft ?? { source: payload.source, base: payload.flow.hash, original: payload.source }
  const dirty = current.source !== current.original
  const stale = dirty && payload.flow.hash !== current.base
  useEffect(() => { if (!stale) setConflict(false) }, [stale])
  const problems = checked && checked.source === current.source ? checked.problems : dirty ? [] : payload.flow.problems
  const call = async (what: string, job: () => Promise<void>) => {
    setBusy(what)
    setError("")
    try { await job() } catch (failure) {
      const problem = failure as ApiError
      if (problem.code === "flow_changed") { setConflict(true); flow.refresh() }
      else {
        setError(problem.message)
        if (problem.problems.length) setChecked({ source: current.source, problems: problem.problems })
      }
    } finally { setBusy("") }
  }
  const validate = () => call("validate", async () => {
    const body: ValidateBody = { name, source: current.source }
    const result = await flow.client.post<ValidatePayload>("/validate", body)
    setChecked({ source: current.source, problems: result.flow.problems })
    if (!result.flow.problems.length) flow.say("Valid: no problems found.")
  })
  const save = (base: string) => call("save", async () => {
    const body: SaveFlowBody = { source: current.source, base_hash: base }
    await flow.client.put(`/flows/${encodeURIComponent(name)}`, body)
    setDraft(null)
    setConflict(false)
    flow.say("Saved. Runs already in progress keep the version they started with.")
    flow.refresh()
  })
  const lines = current.source.split("\n").length
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, padding: theme.space[4], gap: theme.space[3] }}>
      {conflict || stale ? (
        <Notice tone="warn">
          This file changed on disk after you started editing. Load the new version to see it, or overwrite it with yours.
        </Notice>
      ) : null}
      <Row>
        <Button variant="secondary" busy={busy === "validate"} onPress={() => { void validate() }}>Validate</Button>
        {conflict || stale ? (
          <>
            <Button variant="secondary" onPress={() => { setDraft(null); setConflict(false); setChecked(null) }}>Load new version</Button>
            <Button variant="danger" style={dim(Boolean(flow.blocked))} disabled={Boolean(flow.blocked)} busy={busy === "save"} onPress={() => { void save(payload.flow.hash) }}>Overwrite</Button>
          </>
        ) : (
          <Button style={dim(Boolean(flow.blocked) || !dirty)} disabled={Boolean(flow.blocked) || !dirty} busy={busy === "save"} onPress={() => { void save(current.base) }}>Save</Button>
        )}
        {dirty && !conflict && !stale ? <Button variant="ghost" onPress={() => { setDraft(null); setChecked(null) }}>Discard changes</Button> : null}
        <T step="meta" color="ink3">{flow.blocked || (dirty ? "Unsaved changes" : "Saved")}</T>
      </Row>
      {error ? <T step="row" color="danger" alert>{error}</T> : null}
      {checked && checked.source === current.source && !checked.problems.length ? <T step="row" color="ok">Valid: no problems found.</T> : null}
      {problems.length ? <T step="row" weight="600">{plural(problems.length, "problem")}</T> : null}
      <Problems problems={problems} />
      <View>
        <Textarea
          value={current.source}
          onChangeText={(source) => setDraft({ ...current, source })}
          accessibilityLabel={`YAML of ${name}`}
          numberOfLines={lines + 1}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          {...({ readOnly: Boolean(flow.blocked) } as object)}
          style={{ fontFamily: theme.fonts.mono, fontSize: 12, lineHeight: 18, minHeight: 320, height: Math.max(320, (lines + 1) * 18 + 18), paddingVertical: 8 }}
        />
      </View>
    </ScrollView>
  )
}
