// What the forms offer to choose from: providers, skills and other flows.
import type { FlowPayload, FlowsPayload, ProvidersPayload, RolesPayload } from "../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../api/live.tsx"
import { useResource } from "../../api/use-resource.ts"

export function useLookups() {
  const { client } = useFlow()
  const providers = useResource<ProvidersPayload>(client, "/providers", "")
  const flows = useResource<FlowsPayload>(client, "/flows", "")
  const roles = useResource<RolesPayload>(client, "/roles", "")
  return { roles: roles.data?.roles ?? [], providers: providers.data?.providers ?? [], skills: providers.data?.skills ?? [], knowledge: providers.data?.knowledge ?? [], repositories: providers.data?.repositories ?? [], flows: flows.data?.flows ?? [] }
}

export function useSubflow(name: string) {
  const { client } = useFlow()
  return useResource<FlowPayload>(client, name ? `/flows/${encodeURIComponent(name)}` : null, "").data?.flow.def
}
