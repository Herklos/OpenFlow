// Services a flow asks for new items and that keep failing. It goes on trying by itself, less and less often.
import { useFlow } from "../../api/live.tsx"
import { useFlowTitles } from "../../api/use-graphs.ts"
import { dateText } from "../../data/format.ts"
import { TextLink } from "../../ui/text"
import { StateWord } from "./state-word"
import "../../styles/settings.css"

export function FailingPolls() {
  const { polls } = useFlow()
  const titles = useFlowTitles()
  if (!polls.length) return null
  return (
    <ul className="of-list" aria-label="Services that do not answer">
      {polls.map((poll) => (
        <li key={`${poll.flow} ${poll.connection}`} className="of-stopped">
          <div>
            <p className="title">{poll.connection} <StateWord mark="failed" word="Does not answer" /></p>
            <p>{poll.message}</p>
            <p className="more"><TextLink href={`/flow?name=${encodeURIComponent(poll.flow)}`}>{titles[poll.flow] ?? poll.flow}</TextLink> gets nothing new from it since {dateText(poll.since, "datetime")}. It failed {poll.failures} times and is asked again by itself, a little later each time.</p>
          </div>
          <TextLink href="/settings?section=connections">See the connection</TextLink>
        </li>
      ))}
    </ul>
  )
}
