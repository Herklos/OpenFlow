import { EmptyState } from "../../../openboard/src/components/ui/feedback/state"
import { TextLink } from "../ui/parts"

export default function NotFound() {
  return <EmptyState title="Page not found" action={<TextLink href="/">See all flows</TextLink>} />
}
