// Journals written by the real engine, with a fake provider and a clock moved by hand.
import { readEvents } from "../../../src/flow/run/index.ts"
import type { FlowEvent } from "../../../src/flow/types.ts"
import { project, send, start, until, agent } from "../run/helpers.ts"

export { project, send, start, until, agent }

export const journal = (root: string, id: string): FlowEvent[] => readEvents(root, id)

export const HOUR = 3_600_000
