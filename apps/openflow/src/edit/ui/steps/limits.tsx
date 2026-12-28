// What holds an agent back: what it may see of the project, and whose work its model may not check.
import { Select } from "../../../ui"
import { asText, CheckList, ListSetting, Setting, type Bound } from "../controls"
import { readAccess, readApart, writeApart, type Access, type AtLeast } from "./apart.ts"

const HINTS: Partial<Record<Access, string>> = {
  none: "It gets no tools. Its instructions and files must hold all it needs.",
  files: "It can open these files and nothing else: no commands, no changes.",
}

/** What it may do in the project. Less is cheaper, and keeps what other runs wrote out of its answer. */
export function Reach({ bound }: { bound: Bound }) {
  const role = asText(bound.get(["role"]))
  const { access } = readAccess(bound.get(["access"]))
  const change = { value: "write", label: "Look at files and change them" }
  const options = [
    ...(role ? [{ value: "", label: `As the role ${role} says` }, change] : [access === "write" ? change : { ...change, value: "" }]),
    { value: "read", label: "Look at files, and change none" },
    { value: "files", label: "Look at some files only" },
    { value: "none", label: "Nothing: it only has its instructions" },
  ]
  const pick = (next: string) => { bound.set(["access"], next === "files" ? { files: ["docs/**"] } : next || undefined, "Change what it may do in the project"); bound.editor.seal() }
  return (
    <>
      <Setting label="In the project it may" name="access" hint={HINTS[access]} problems={bound.problems("access")}>
        <Select value={access} options={options} onChange={pick} />
      </Setting>
      {access === "files" ? <ListSetting bound={bound} path={["access", "files"]} label="Files it can open" placeholder="docs/**, {{ inputs.file }}" hint="Paths in the project, and folders that end in /**. Separate with commas. An entry that turns out empty is left out." /> : null}
    </>
  )
}

/** Steps whose work this one checks: its model must be another one, and usually of another maker. */
export function Apart({ bound, others }: { bound: Bound; others: string[] }) {
  const { nodes, atLeast } = readApart(bound.get(["independent_of"]))
  if (!others.length && !nodes.length) return null
  const save = (next: string[], least: AtLeast) => { bound.set(["independent_of"], writeApart(next, least), "Change the rule for its model"); bound.editor.seal() }
  return (
    <>
      <CheckList label="Must use another model than" name="independent_of" options={others} chosen={nodes} problems={bound.problems("independent_of")} empty="" onChange={(next) => save(next, atLeast)} />
      {nodes.length ? (
        <Setting label="How different" name="independent_of.at_least" hint={atLeast === "model" ? "Two models of one maker can miss the same mistakes. The run says so where a person decides." : undefined}>
          <Select value={atLeast} onChange={(next) => save(nodes, next as AtLeast)} options={[{ value: "", label: "As the project says, in Settings" }, { value: "maker", label: "A model of another maker" }, { value: "model", label: "Another model, also of the same maker" }]} />
        </Setting>
      ) : null}
    </>
  )
}
