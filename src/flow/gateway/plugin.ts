// The plugin OpenFlow hands to the opencode server it starts: the tools of `connections:`, the sandbox of a dry run, and a
// moment before each request that follows another, in which a cap can stop the agent.
import { HOLD_MS } from "../providers/usage.ts"
import { gatewayHooks } from "./hooks.ts"
import { shellHooks } from "./shell.ts"

export default {
  id: "openflow-gateway",
  async setup(ctx: any) {
    await gatewayHooks(ctx)
    if (process.env.OPENFLOW_DRY) await shellHooks(ctx, process.env.OPENFLOW_DRY)
    await ctx.session.hook("context", () => new Promise((done) => setTimeout(done, HOLD_MS)))
  },
}
