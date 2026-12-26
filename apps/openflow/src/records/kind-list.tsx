// The kinds of records with how many there are, or how to make the first kind.
import { Link } from "expo-router"
import type { KindsPayload } from "../../../../src/flow/web/contract.ts"
import { plainName } from "../data/format.ts"
import { plural } from "../model/format.ts"
import { useFlow } from "../api/live.tsx"
import { Section } from "../blocks/section"
import { Problems } from "../ui/banner"
import { Button } from "../ui/button"
import { Code } from "../ui/text"
import { kindYaml } from "./model/records.ts"

function NoKinds() {
  const { say } = useFlow()
  const copy = () => { void (navigator.clipboard?.writeText(kindYaml()) ?? Promise.reject()).then(() => say("Copied the file."), () => say("Could not copy. Select the text and copy it.")) }
  return (
    <div className="of-rec-none">
      <h2>No kinds of records yet</h2>
      <p>Records are things that outlive a run, such as invoices, tickets or candidates. To start, save a file like this one in your project as .flows/kinds/invoice.yaml. It then shows up here.</p>
      <Code label="Example kind file">{kindYaml()}</Code>
      <Button onPress={copy}>Copy the file</Button>
    </div>
  )
}

/** From this many kinds on, the ones with no records are listed apart: packs bring many at once. */
const MANY = 8

export function KindList({ kinds }: { kinds: KindsPayload["kinds"] }) {
  if (!kinds.length) return <NoKinds />
  const empty = kinds.filter((k) => k.count === 0 && !k.problems.length)
  if (kinds.length < MANY || !empty.length || empty.length === kinds.length) return <Rows kinds={kinds} />
  return (
    <div className="of-stack" style={{ gap: 24 }}>
      <Rows kinds={kinds.filter((k) => !empty.includes(k))} />
      <Section title="Nothing in these yet"><Rows kinds={empty} /></Section>
    </div>
  )
}

function Rows({ kinds }: { kinds: KindsPayload["kinds"] }) {
  return (
    <ul className="of-list">
      {kinds.map((kind) => {
        const title = kind.def?.title ?? plainName(kind.name)
        return (
          <li key={kind.name}>
            {kind.def ? (
              <Link href={`/records?kind=${encodeURIComponent(kind.name)}`} className="of-rec-kind">
                <span className="title">{title}</span>
                <span className="sub">{kind.def.description}</span>
                <span className="count">{kind.count ? `${plural(kind.count, "record")}, ${kind.open ?? 0} open` : "No records"}</span>
              </Link>
            ) : (
              <div className="of-rec-kind"><span className="title">{title}</span><span className="sub">Fix the errors in this kind file to see its records.</span></div>
            )}
            {kind.problems.length ? <div className="of-rec-kind-problems"><Problems problems={kind.problems} /></div> : null}
          </li>
        )
      })}
    </ul>
  )
}
