import { Link, type Href } from "expo-router"
import { AcrossBars, UprightBars } from "../blocks/bars"
import { PrintButton, SheetTools } from "../blocks/sheet-tools"
import { Figures } from "../blocks/figures"
import { Empty } from "../ui/banner"
import { chartTitle, columns, figureItems, figureSheet, leftOut, rows, type Figures as Screen } from "./model/figures.ts"

export function FiguresView({ screen, embedded }: { screen: Screen; embedded?: boolean }) {
  const name = screen.kind.title.toLowerCase()
  const href = `/records?kind=${encodeURIComponent(screen.kind.name)}` as Href
  if (!screen.total) {
    return (
      <div className="of-view-scroll"><div className="of-column">
        <Empty title={screen.hidden ? `No ${name} here now` : `No ${name} yet`} body={screen.hidden ? `This screen counts only some ${name}. ${screen.hidden} ${screen.hidden === 1 ? "does" : "do"} not match it.` : "Add one in Records, or let a flow write them."} action={<Link href={href} className="of-link">Open {name}</Link>} />
      </div></div>
    )
  }
  const periods = screen.by?.every && screen.groups?.length ? columns(screen) : undefined
  return (
    <div className="of-view-scroll">
      <div className="of-column">
        {screen.figures.length ? <Figures items={figureItems(screen)} /> : null}
        {periods ? <UprightBars title={chartTitle(screen)} columns={periods.columns} top={periods.top} />
          : screen.by && !screen.by.every && screen.groups?.length ? <AcrossBars title={chartTitle(screen)} names={screen.by.title} values={screen.measure!.title} rows={rows(screen)} />
          : null}
        {screen.groups?.length && !embedded ? <SheetTools name={screen.title} rows={() => figureSheet(screen)} /> : null}
        {leftOut(screen).map((line) => <p key={line} className="of-note">{line}</p>)}
        <p className="of-note"><Link href={href} className="of-link">Open {name}</Link></p>
        {embedded ? null : <div><PrintButton small /></div>}
      </div>
    </div>
  )
}
