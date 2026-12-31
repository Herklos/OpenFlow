// The unit or agent that keeps `openflow up` running: its text, where it goes and the commands around it.
// It names no key: the environment comes from a file the person owns, outside the project.
import { createHash } from "node:crypto"
import { basename, isAbsolute, join } from "node:path"

export type ServiceOptions = { platform: string; root: string; node: string; bin: string; home: string; env: Record<string, string | undefined>; uid: number; envFile?: string }

export type Service = {
  platform: "linux" | "darwin"
  name: string
  /** The unit or plist, and where it goes. */
  file: string
  text: string
  envFile: string
  /** What the environment file starts with when there is none. */
  envText: string
  log: string
  install: string[][]
  remove: string[][]
  status: string[]
  /** Linux: whether the service stays when its person logs out, and what makes it stay. */
  linger?: { ask: string[]; set: string[] }
}

export const serviceLog = (root: string) => join(root, ".flows", "state", "service.log")

const configHome = (options: ServiceOptions) => (options.env.XDG_CONFIG_HOME && isAbsolute(options.env.XDG_CONFIG_HOME) ? options.env.XDG_CONFIG_HOME : join(options.home, ".config"))

/** One per project: its folder name, and a few hex digits of the whole path for two folders of one name. */
export function serviceName(root: string): string {
  const slug = basename(root).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "project"
  return `${slug}-${createHash("sha256").update(root).digest("hex").slice(0, 6)}`
}

/** Read by systemd and by `sh` alike. */
const assignment = (name: string, value: string) => `${name}="${value.replace(/[\\"$`]/g, "\\$&")}"\n`

const specifiers = (text: string) => text.replace(/%/g, "%%")
const argument = (text: string) => `"${specifiers(text).replace(/[\\"]/g, "\\$&").replace(/\$/g, "$$$$")}"`

export function unitText({ root, node, bin, envFile }: { root: string; node: string; bin: string; envFile: string }): string {
  return `# Written by "openflow service install"; "openflow service remove" deletes it.
[Unit]
Description=openflow host of ${specifiers(root)}

[Service]
Type=simple
WorkingDirectory=${specifiers(root)}
EnvironmentFile=-${specifiers(envFile)}
ExecStart=${argument(node)} ${argument(bin)} service run
Restart=on-failure
RestartSec=30

[Install]
WantedBy=default.target
`
}

const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
/** launchd has no environment file, so a shell reads it first. */
const SOURCE = 'set -a; [ -f "$1" ] && . "$1"; set +a; exec "$2" "$3" service run'

export function plistText({ label, root, node, bin, envFile }: { label: string; root: string; node: string; bin: string; envFile: string }): string {
  const list = ["/bin/sh", "-c", SOURCE, "openflow", envFile, node, bin].map((part) => `    <string>${xml(part)}</string>`).join("\n")
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- Written by "openflow service install"; "openflow service remove" deletes it. -->
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xml(label)}</string>
  <key>ProgramArguments</key>
  <array>
${list}
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(root)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>30</integer>
  <key>StandardErrorPath</key>
  <string>${xml(join(root, ".flows", "state", "service.err.log"))}</string>
</dict>
</plist>
`
}

export function serviceFor(options: ServiceOptions): Service {
  const { platform, root, node, bin, home, uid } = options
  if (platform !== "linux" && platform !== "darwin") throw new Error(`openflow has no service for ${platform}: keep "openflow up" running with the tool of your system`)
  for (const path of [root, node, bin, options.envFile ?? ""]) if (/[\n\r]/.test(path)) throw new Error("a path with a line break cannot go into a service file")
  const name = serviceName(root)
  const envFile = options.envFile ?? join(configHome(options), "openflow", `${name}.env`)
  const common = { name, envFile, envText: assignment("PATH", options.env.PATH ?? "/usr/local/bin:/usr/bin:/bin"), log: serviceLog(root) }
  if (platform === "linux") {
    const unit = `openflow-${name}.service`
    const ctl = (...args: string[]) => ["systemctl", "--user", ...args]
    return {
      ...common, platform, file: join(configHome(options), "systemd", "user", unit), text: unitText({ root, node, bin, envFile }),
      install: [ctl("daemon-reload"), ctl("enable", unit), ctl("restart", unit)],
      remove: [ctl("disable", "--now", unit), ctl("daemon-reload")],
      status: ctl("is-active", unit),
      linger: { ask: ["loginctl", "show-user", String(uid), "--property=Linger", "--value"], set: ["loginctl", "enable-linger", String(uid)] },
    }
  }
  const label = `dev.openflow.${name}`
  const file = join(home, "Library", "LaunchAgents", `${label}.plist`)
  const domain = `gui/${uid}`
  return {
    ...common, platform, file, text: plistText({ label, root, node, bin, envFile }),
    // A second install replaces the loaded one, so it goes out first.
    install: [["launchctl", "bootout", `${domain}/${label}`], ["launchctl", "bootstrap", domain, file]],
    remove: [["launchctl", "bootout", `${domain}/${label}`]],
    status: ["launchctl", "print", `${domain}/${label}`],
  }
}
