// The kinds of records with how many there are, or how to make the first kind.
import type { ReactNode } from "react"
import { Link } from "expo-router"
import type { KindsPayload } from "../../../../src/flow/web/contract.ts"
import { plainName } from "../data/format.ts"
import { plural } from "../model/format.ts"
import { Section } from "../blocks/section"
import { Problems } from "../ui/banner"

function NoKinds({ create }: { create: ReactNode }) {
  return (
    <div className="of-rec-none">
      <h2>No kinds of records yet</h2>
      <p>Records are things that outlive a run, such as invoices, tickets or candidates. A kind says what they hold and which steps they go through. Make one here, or add a pack that brings some.</p>
      <div className="of-actions">{create}<Link href="/packs" className="of-link">Browse packs</Link></div>
    </div>
  )
}

/** From this many kinds on, the ones with no records are listed apart: packs bring many at once. */
const MANY = 8

export function KindList({ kinds, create }: { kinds: KindsPayload["kinds"]; /** The button that makes a kind. */ create: ReactNode }) {
  if (!kinds.length) return <NoKinds create={create} />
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
              <div className="of-rec-kind"><span className="title">{title}</span><span className="sub">Fix the errors in this kind to see its records.</span><Link href={`/records?kind=${encodeURIComponent(kind.name)}&edit=1`} className="count of-link">Edit</Link></div>
            )}
            {kind.problems.length ? <div className="of-rec-kind-problems"><Problems problems={kind.problems} /></div> : null}
          </li>
        )
      })}
    </ul>
  )
}
