// The plugin OpenFlow hands to the opencode server it starts: only the tools of `connections:`.
import { gatewayHooks } from "./hooks.ts"

export default { id: "openflow-gateway", setup: gatewayHooks }
