// Where a step works: the project folder, a git worktree of its own, or the one of another step.
import { Select } from "../../ui"
import { isRaw } from "../model/doc.ts"
import { setField } from "../model/fields.ts"
import type { Lookups } from "./agent-form"
import { ChoiceSetting, Setting, TextSetting, asText, type Bound } from "./controls"

/** `own`: the step can have a worktree of its own. */
export function Workspace({ bound, own, lookups }: { bound: Bound; own?: boolean; lookups?: Lookups }) {
  const id = bound.target.kind === "node" ? bound.target.id : ""
  const nodes = bound.editor.model!.nodes
  const sharable = nodes.filter((n) => n.id !== id && (n.effective.isolation === "worktree" || isRaw(n.effective.worktree) || n.effective.worktree_of !== undefined))
  const has = bound.get(["isolation"]) === "worktree" || isRaw(bound.get(["worktree"]))
  const value = bound.get(["worktree_of"]) !== undefined ? `share:${asText(bound.get(["worktree_of"]))}` : has ? "own" : "none"
  const options = [
    { value: "none", label: "The project folder" },
    ...(own ? [{ value: "own", label: "Its own git worktree" }] : []),
    ...sharable.map((n) => ({ value: `share:${n.id}`, label: `The worktree of ${n.id}` })),
  ]
  if (!options.some((o) => o.value === value)) options.push({ value, label: `${value.replace("share:", "The worktree of ")} (not available)` })
  const change = (next: string) => {
    bound.editor.apply((text) => {
      let out = own ? setField(text, bound.target, ["isolation"], next === "own" ? "worktree" : undefined) : text
      if (own) out = setField(out, bound.target, ["worktree"], undefined)
      return setField(out, bound.target, ["worktree_of"], next.startsWith("share:") ? next.slice(6) : undefined)
    }, "Change where the step works")
  }
  return (
    <>
      <Setting label="Works in" name={!own || value.startsWith("share:") ? "worktree_of" : "isolation"} problems={[...bound.problems("worktree_of"), ...bound.problems("isolation")]}>
        <Select value={value} options={options} onChange={change} />
      </Setting>
      {own && value === "own" ? <Branch bound={bound} repositories={lookups?.repositories ?? []} /> : null}
    </>
  )
}

/** Which repository, and which branch the worktree starts from or is on. */
function Branch({ bound, repositories }: { bound: Bound; repositories: string[] }) {
  const raw = bound.get(["worktree"])
  const tree = isRaw(raw) ? raw : {}
  const mode = tree.branch !== undefined ? "branch" : tree.from !== undefined ? "from" : "usual"
  const change = (next: string) => bound.editor.apply((text) => {
    const named = asText(tree.branch ?? tree.from) || "main"
    let out = text
    for (const key of ["branch", "from"]) out = setField(out, bound.target, ["worktree", key], undefined)
    if (next !== "usual") return setField(out, bound.target, ["worktree", next], named)
    return tree.repository === undefined ? setField(setField(out, bound.target, ["worktree"], undefined), bound.target, ["isolation"], "worktree") : out
  }, "Change the branch of the step")
  return (
    <>
      {repositories.length || tree.repository !== undefined
        ? <ChoiceSetting bound={bound} path={["worktree", "repository"]} label="Repository" options={[{ value: "", label: "This project" }, ...repositories.map((name) => ({ value: name, label: name }))]} />
        : null}
      <Setting label="Branch" name="worktree" problems={bound.problems("worktree")}>
        <Select value={mode} onChange={change} options={[
          { value: "usual", label: "A new one, from the usual branch" },
          { value: "from", label: "A new one, from a branch you name" },
          { value: "branch", label: "On a branch you name" },
        ]} />
      </Setting>
      {mode === "usual" ? null : <TextSetting bound={bound} path={["worktree", mode]} label={mode === "from" ? "Start from" : "Work on"} placeholder="{{ inputs.branch }}" hint={mode === "from" ? "A branch, a tag or a commit." : "Its commits go on that branch. Only one run can work on it at a time."} mono />}
    </>
  )
}
