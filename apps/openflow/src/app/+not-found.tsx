import { Empty } from "../ui/banner"
import { TextLink } from "../ui/text"

export default function NotFound() {
  return <div className="of-page"><div className="of-column"><Empty title="Page not found" action={<TextLink href="/">See all flows</TextLink>} /></div></div>
}
