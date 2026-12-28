// The plugin OpenFlow hands to the opencode server it starts: the tools of `connections:`, and the sandbox of a dry run.
import { gatewayHooks } from "./hooks.ts"
import { shellHooks } from "./shell.ts"

export default {
  id: "openflow-gateway",
  async setup(ctx: any) {
    await gatewayHooks(ctx)
    if (process.env.OPENFLOW_DRY) await shellHooks(ctx, process.env.OPENFLOW_DRY)
  },
}
