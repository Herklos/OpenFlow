// How different the model of a reviewer must be, when a step does not say it itself.
import type { SaveConfigBody } from "../../../../../src/flow/web/contract.ts"
import { Field } from "../../ui/field"
import { Select } from "../../ui/select"
import { useConfig } from "./use-config.ts"

type Least = "maker" | "model"
const OPTIONS = [{ value: "maker", label: "A model of another maker" }, { value: "model", label: "Another model, also of the same maker" }]

/** Nothing with an engine that does not know it. */
export function Independence() {
  const config = useConfig()
  const least = (config.data as { independence?: Least } | undefined)?.independence
  if (!least) return null
  return (
    <section className="of-settings-group" aria-labelledby="h-independence">
      <h2 id="h-independence">Reviews</h2>
      <p className="of-settings-note">A step can ask that its work is checked by a model that did not write it. Models of one maker can miss the same mistakes.</p>
      <Field label="The reviewer is" error={config.errorOf("independence") || undefined} hint={least === "model" ? "For a project with one maker signed in. A run says so where a person decides. The very same model is always refused." : "With one maker signed in, such a review is refused. Another model of the same maker can be let through."}>
        <Select value={least} options={OPTIONS} disabled={config.busy === "independence" || Boolean(config.blocked)} onChange={(next) => void config.save("independence", { independence: next } as Omit<SaveConfigBody, "base">, "Saved who may review.")} />
      </Field>
      {config.blocked ? <p className="of-settings-note">{config.blocked}</p> : null}
    </section>
  )
}
