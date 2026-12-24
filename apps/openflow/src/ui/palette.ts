// OpenFlow's own colours and type (docs/UI.md). Chrome is monochrome; a hue is always the state of a run.
import type { NodeStatus, RunStatus } from "../../../../src/flow/types.ts"

export type Palette = {
  panel: string
  plate: string
  groove: string
  ink: string
  ink2: string
  onInk: string
  hover: string
  running: string
  waiting: string
  waitingFill: string
  done: string
  failed: string
}

export const light: Palette = {
  panel: "#E6EBE7", plate: "#FAFCFA", groove: "#CBD4CE", ink: "#15201B", ink2: "#4A5852", onInk: "#FAFCFA", hover: "#DCE3DE",
  running: "#1557D6", waiting: "#8F5A00", waitingFill: "#FFD978", done: "#1B7446", failed: "#BE2A1C",
}

export const dark: Palette = {
  panel: "#18221E", plate: "#212D28", groove: "#35443D", ink: "#E9F0EC", ink2: "#A9B8B0", onInk: "#15201B", hover: "#2A3832",
  running: "#7FB0FF", waiting: "#FFD978", waitingFill: "#4A3A10", done: "#6CCB97", failed: "#FF8E80",
}

export const paletteOf = (scheme: "light" | "dark"): Palette => (scheme === "dark" ? dark : light)

export const fonts = { sans: '"Overpass Variable", system-ui, sans-serif', mono: '"Overpass Mono Variable", ui-monospace, Menlo, monospace' }
export const type = { 12: 16, 13: 18, 15: 22, 18: 24, 24: 30, 32: 38 } as const
export const radius = { stop: 6, control: 6, float: 10 }

/** The hue of a state. Undefined means no hue: the state is drawn in ink or groove. */
export function hue(status: NodeStatus | RunStatus | undefined): "running" | "waiting" | "done" | "failed" | undefined {
  if (status === "running" || status === "retrying") return "running"
  if (status === "waiting" || status === "interrupted") return "waiting"
  if (status === "succeeded") return "done"
  if (status === "failed") return "failed"
}
