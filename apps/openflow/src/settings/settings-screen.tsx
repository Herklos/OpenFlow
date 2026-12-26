// /settings?section=: what flows may spend, who runs their agents and how well, and which outside services they reach.
import { useLocalSearchParams, useRouter } from "expo-router"
import { Segmented } from "../ui/segmented"
import { CalendarSection } from "./calendar/calendar-section"
import { ConnectionsSection } from "./connections-section"
import { EvalsSection } from "./evals/evals-section"
import { KnowledgeSection } from "./project/knowledge-section"
import { NoticesSection } from "./project/notices-section"
import { RulesSection } from "./project/rules-section"
import { PrivacySection } from "../privacy/privacy-section"
import { ProvidersSection } from "./providers-section"
import { RolesSection } from "./roles-section"
import { SpendingSection } from "./spending-section"
import { YouSection } from "./you/you-section"
import "../styles/settings.css"

const SECTIONS = [
  { value: "spending", label: "Spending", view: SpendingSection },
  { value: "providers", label: "Providers", view: ProvidersSection },
  { value: "roles", label: "Roles", view: RolesSection },
  { value: "evals", label: "Evaluations", view: EvalsSection },
  { value: "knowledge", label: "Knowledge", view: KnowledgeSection },
  { value: "rules", label: "Rules", view: RulesSection },
  { value: "notices", label: "Notices", view: NoticesSection },
  { value: "calendar", label: "Calendar", view: CalendarSection },
  { value: "privacy", label: "Personal data", view: PrivacySection },
  { value: "connections", label: "Connections", view: ConnectionsSection },
  { value: "you", label: "You", view: YouSection },
] as const

export function SettingsScreen() {
  const router = useRouter()
  const { section } = useLocalSearchParams<{ section?: string }>()
  const current = SECTIONS.find((s) => s.value === section) ?? SECTIONS[0]
  const View = current.view
  return (
    <div className="of-screen">
      <div className="of-bar">
        <div className="name"><h1>Settings</h1></div>
        <div className="tabs">
          <Segmented label="Section" value={current.value} onChange={(value) => router.setParams({ section: value })} options={SECTIONS.map(({ value, label }) => ({ value, label }))} />
        </div>
      </div>
      <div className="of-page">
        <div className="of-column of-settings"><View /></div>
      </div>
    </div>
  )
}
