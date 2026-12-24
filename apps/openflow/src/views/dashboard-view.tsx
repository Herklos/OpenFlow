import type { ReactNode } from "react"
import type { ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { Empty } from "../ui/banner"
import { Section } from "../blocks/section"
import { screenHref } from "./model/embed.ts"

type Dashboard = Extract<ScreenPayload, { type: "dashboard" }>

/** Other screens of the same owner side by side. `draw` fetches and draws one, as its own page would. */
export function DashboardView({ screen, draw }: { screen: Dashboard; draw: (block: Dashboard["blocks"][number]) => ReactNode }) {
  return (
    <div className="of-view-scroll">
      <div className="of-column wide">
        {!screen.blocks.length ? <Empty title="This dashboard is empty" body="Add blocks to it in the domain or flow file." /> : null}
        <div className="of-dash">
          {screen.blocks.map((block, i) => (
            <div key={`${block.screen} ${i}`} className={`of-block ${block.width}`}>
              <Section title={block.title} href={screenHref(screen.owner, block)}>{draw(block)}</Section>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
