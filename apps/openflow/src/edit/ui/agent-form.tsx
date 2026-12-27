// An agent step and a conversation: who does it, what it is told, and what it must answer.
import { Button, Select } from "../../ui"
import { references } from "../model/available.ts"
import { isRaw } from "../model/doc.ts"
import { setField } from "../model/fields.ts"
import type { useLookups } from "../state/use-lookups.ts"
import { CommonSettings } from "./common-settings"
import { CheckList, ChoiceSetting, ListSetting, LongSetting, More, NumberSetting, Setting, TextSetting, asText, type Bound } from "./controls"
import { ChoicesEditor, PairsEditor, ShapeEditor } from "./lists"
import { OutputFiles } from "./steps/more-settings"
import { ProposalsSetting, RoleSetting } from "./steps/proposals-form"
import { GrantsSetting, KnowledgeSetting } from "./steps/reach"
import { MoneySetting } from "./steps/triggers"

export type Lookups = ReturnType<typeof useLookups>

/** Own working copy, another step's, or none. */
export function Workspace({ bound, own }: { bound: Bound; own: boolean }) {
  const id = bound.target.kind === "node" ? bound.target.id : ""
  const nodes = bound.editor.model!.nodes
  const sharable = nodes.filter((n) => n.id !== id && (n.effective.isolation === "worktree" || n.effective.worktree_of !== undefined))
  const value = bound.get(["worktree_of"]) !== undefined ? `share:${asText(bound.get(["worktree_of"]))}` : bound.get(["isolation"]) === "worktree" ? "own" : "none"
  const options = [
    { value: "none", label: "The project folder" },
    ...(own ? [{ value: "own", label: "Its own git worktree and branch" }] : []),
    ...sharable.map((n) => ({ value: `share:${n.id}`, label: `The worktree of ${n.id}` })),
  ]
  if (!options.some((o) => o.value === value)) options.push({ value, label: `${value.replace("share:", "The worktree of ")} (not available)` })
  const change = (next: string) => {
    bound.editor.apply((text) => {
      // Only an agent has `isolation`; a script can only share a worktree.
      let out = own ? setField(text, bound.target, ["isolation"], next === "own" ? "worktree" : undefined) : text
      out = setField(out, bound.target, ["worktree_of"], next.startsWith("share:") ? next.slice(6) : undefined)
      return out
    }, "Change where the step works")
  }
  return (
    <Setting label="Works in" name={!own || value.startsWith("share:") ? "worktree_of" : "isolation"} problems={[...bound.problems("worktree_of"), ...bound.problems("isolation")]}>
      <Select value={value} options={options} onChange={change} />
    </Setting>
  )
}

/** The prompt, or the note that it lives in a file. */
export function Prompt({ bound, label, refs }: { bound: Bound; label: string; refs: ReturnType<typeof references> }) {
  const file = bound.get(["prompt_file"])
  const id = bound.target.kind === "node" ? bound.target.id : ""
  if (file === undefined) return <LongSetting bound={bound} path={["prompt"]} label={label} rows={10} refs={refs} />
  const node = bound.editor.def?.nodes.find((n) => n.id === id)
  const known = node && (node.type === "agent" || node.type === "human" || node.type === "chat") ? node.prompt : ""
  const inline = () => bound.editor.apply((text) => setField(setField(text, bound.target, ["prompt_file"], undefined), bound.target, ["prompt"], known || "Describe the task."), "Write the prompt in the flow")
  return (
    <div className="of-ed-setting">
      <TextSetting bound={bound} path={["prompt_file"]} label={`${label} are in a file`} hint="A file under .flows/prompts/, read when the step starts." mono />
      <Button small onPress={inline}>Write them here instead</Button>
    </div>
  )
}

const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : typeof value === "string" ? [value] : [])

/** Files that go with the prompt. */
const AttachSetting = ({ bound }: { bound: Bound }) => <ListSetting bound={bound} path={["attach"]} label="Files it is given" placeholder="{{ inputs.photo }}" hint="Pictures, PDFs and text: paths in the project, or files of an earlier step such as {{ nodes.scan.artifacts }}. Separate with commas." />

/** What it may do in the project. Less is cheaper, and keeps what other runs wrote out of its answer. */
function Reach({ bound }: { bound: Bound }) {
  const role = asText(bound.get(["role"]))
  const change = { value: "write", label: "Look at files and change them" }
  const options = [
    ...(role ? [{ value: "", label: `As the role ${role} says` }, change] : [{ ...change, value: "" }]),
    { value: "read", label: "Look at files, and change none" },
    { value: "none", label: "Nothing: it only has its instructions" },
  ]
  return <ChoiceSetting bound={bound} path={["access"]} label="In the project it may" options={!role && bound.get(["access"]) === "write" ? [change, ...options.slice(1)] : options} hint={bound.get(["access"]) === "none" ? "It gets no tools. Its instructions and files must hold all it needs." : undefined} />
}

/** Who does the work and what it may reach: the same for a step and for a conversation. */
function Worker({ bound, lookups }: { bound: Bound; lookups: Lookups }) {
  const chosen = bound.get(["provider"])
  const provider = lookups.providers.find((p) => (chosen ? p.name === chosen : p.default))
  const usual = lookups.providers.find((p) => p.default)
  return (
    <>
      <RoleSetting bound={bound} lookups={lookups} />
      <ChoiceSetting
        bound={bound}
        path={["provider"]}
        label="Provider"
        hint={provider?.problems.length ? provider.problems.join(". ") : undefined}
        options={[{ value: "", label: usual ? `Default (${usual.name})` : "Choose a provider" }, ...lookups.providers.map((p) => ({ value: p.name, label: p.name }))]}
      />
      <TextSetting bound={bound} path={["model"]} label="Model" placeholder={provider?.model ?? "The provider's model"} mono />
      <CheckList label="Skills" name="skills" options={lookups.skills} chosen={list(bound.get(["skills"]))} problems={bound.problems("skills")} empty="This project has no skills under .flows/skills/." onChange={(next) => bound.set(["skills"], next, "Change skills")} />
      <KnowledgeSetting bound={bound} sources={lookups.knowledge} />
      <GrantsSetting bound={bound} />
      <Reach bound={bound} />
    </>
  )
}

function WorkerMore({ bound }: { bound: Bound }) {
  return (
    <>
      <TextSetting bound={bound} path={["agent"]} label="Agent profile" />
      {bound.get(["system_file"]) !== undefined ? <TextSetting bound={bound} path={["system_file"]} label="System prompt file" mono /> : <LongSetting bound={bound} path={["system"]} label="System prompt" rows={3} />}
      <PairsEditor bound={bound} path={["env"]} title="Environment variables" add="Add a variable" empty="None." base="NAME" />
    </>
  )
}

const Fallbacks = ({ bound }: { bound: Bound }) => <ListSetting bound={bound} path={["fallback_models"]} label="Fallback models" hint="Tried in order when the provider fails. Separate with commas." />

export function AgentForm({ bound, lookups }: { bound: Bound; lookups: Lookups }) {
  const id = bound.target.kind === "node" ? bound.target.id : ""
  const model = bound.editor.model!
  const refs = references(model, id)
  const others = model.nodes.filter((n) => n.id !== id && n.effective.type === "agent").map((n) => n.id)
  const independent = list(bound.get(["independent_of"]))
  return (
    <>
      <Prompt bound={bound} label="Instructions" refs={refs} />
      <AttachSetting bound={bound} />
      <Worker bound={bound} lookups={lookups} />
      <ShapeEditor bound={bound} path={["output"]} title="Answer it must give" />
      <ProposalsSetting bound={bound} lookups={lookups} />
      <Workspace bound={bound} own />
      {others.length || independent.length ? (
        <CheckList label="Must use a different model family than" name="independent_of" options={others} chosen={independent} problems={bound.problems("independent_of")} empty="" onChange={(next) => bound.set(["independent_of"], next, "Change the model family rule")} />
      ) : null}
      <More>
        <Fallbacks bound={bound} />
        <MoneySetting bound={bound} path={["max_cost_usd"]} label="Most to spend in one attempt (USD)" hint="Reaching it stops the agent and pauses the run." />
        <TextSetting bound={bound} path={["effort"]} label="How long it may think" placeholder="medium" hint="A level its model has, often low, medium or high. Empty: the provider decides. More takes longer and costs more." />
        <ChoiceSetting bound={bound} path={["session"]} label="Later visits" fallback="new" options={[{ value: "new", label: "Start a new session" }, { value: "continue", label: "Continue the first session" }]} />
        <CommonSettings bound={bound} refs={refs} />
        <OutputFiles bound={bound} />
        <WorkerMore bound={bound} />
        {isRaw(bound.get(["options"])) ? <p className="of-ed-hint">This step passes extra options to the provider. Edit them in the YAML tab.</p> : null}
      </More>
    </>
  )
}

/** A conversation: what the agent is after, who starts, and what comes out of it. */
export function ChatForm({ bound, lookups }: { bound: Bound; lookups: Lookups }) {
  const refs = references(bound.editor.model!, bound.target.kind === "node" ? bound.target.id : "")
  return (
    <>
      <Prompt bound={bound} label="Instructions for the agent" refs={refs} />
      <AttachSetting bound={bound} />
      <ChoiceSetting bound={bound} path={["opens"]} label="Who speaks first" fallback="agent" options={[{ value: "agent", label: "The agent" }, { value: "person", label: "The person" }]} />
      <ShapeEditor bound={bound} path={["output"]} title="What it writes down at the end" empty="Nothing. Add fields, and the agent fills them in from the conversation for the person to confirm." />
      <ChoicesEditor bound={bound} usual={[{ id: "done", label: "Done" }]} title="Ways to end it" />
      <Worker bound={bound} lookups={lookups} />
      <TextSetting bound={bound} path={["assignee"]} label="Who is asked" placeholder="Ana" hint="A name, shown with the conversation and sent in notifications." />
      <TextSetting bound={bound} path={["due"]} label="Due" placeholder="2d" hint="Such as 2d or 4h, or a value that gives a date." />
      <More>
        <NumberSetting bound={bound} path={["max_turns"]} label="Answers of the agent at most" placeholder="40" />
        <TextSetting bound={bound} path={["remind"]} label="Remind" placeholder="1d" hint="Such as 1d, or a value that gives a date." />
        <Fallbacks bound={bound} />
        <MoneySetting bound={bound} path={["max_cost_usd"]} label="Most to spend in one attempt (USD)" hint="Reaching it stops the agent and pauses the run." />
        <Workspace bound={bound} own={false} />
        <CommonSettings bound={bound} refs={refs} />
        <WorkerMore bound={bound} />
      </More>
    </>
  )
}
