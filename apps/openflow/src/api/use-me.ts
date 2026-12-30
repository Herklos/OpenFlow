// Who reads the page: the person who signed in, else the name typed in the settings.
import { answerers, nameOf, refused } from "../../../../src/flow/people/may.ts"
import type { HumanOption, HumanRequest } from "../../../../src/flow/types.ts"
import { useFlow } from "./live.tsx"
import { ME, useLocal } from "./use-local.ts"

/** Names with commas between them: a person also answers to their id and their groups. */
export function useMe(): string {
  const said = useLocal(ME)
  const { info } = useFlow()
  const id = info?.me?.id
  const person = id ? info?.people?.[id] : undefined
  return person ? [id, person.name, ...person.groups].filter(Boolean).join(", ") : said
}

/** What the page can say about who may answer. The server checks it again. */
export function useAnswerers() {
  const { info } = useFlow()
  const people = info?.people
  const me = info?.me?.id ?? "you"
  return {
    people,
    why: (request: HumanRequest, option?: HumanOption) => refused(people, request, me, option)?.message ?? "",
    mine: (request: HumanRequest) => !!people && !!answerers(people, request)?.includes(me),
    name: (id: string) => nameOf(people, id),
  }
}
