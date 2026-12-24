// Undo and redo as a history of texts. Typing in one field is one step.
export type Step = { text: string; label: string; key?: string }
export type History = { steps: Step[]; at: number }

const LIMIT = 200

export const start = (text: string): History => ({ steps: [{ text, label: "Open" }], at: 0 })
export const textOf = (history: History): string => history.steps[history.at]!.text

/** Adds a step. Pushes with the same `key` as the current step replace it. */
export function push(history: History, text: string, label: string, key?: string): History {
  const current = history.steps[history.at]!
  if (text === current.text) return history
  const merge = key !== undefined && current.key === key && history.at === history.steps.length - 1 && history.at > 0
  const steps = history.steps.slice(0, merge ? history.at : history.at + 1)
  // Typing back to where the field began leaves no step behind.
  if (merge && steps[steps.length - 1]!.text === text) return { steps, at: steps.length - 1 }
  steps.push({ text, label, key })
  const drop = Math.max(0, steps.length - LIMIT)
  return { steps: steps.slice(drop), at: steps.length - drop - 1 }
}

/** The next change to this field starts a new step. */
export function seal(history: History): History {
  const current = history.steps[history.at]!
  if (current.key === undefined) return history
  const steps = history.steps.slice()
  steps[history.at] = { text: current.text, label: current.label }
  return { steps, at: history.at }
}

export const canUndo = (history: History) => history.at > 0
export const canRedo = (history: History) => history.at < history.steps.length - 1
export const undoLabel = (history: History) => (canUndo(history) ? history.steps[history.at]!.label : "")
export const redoLabel = (history: History) => (canRedo(history) ? history.steps[history.at + 1]!.label : "")
export const undo = (history: History): History => (canUndo(history) ? { ...seal(history), at: history.at - 1 } : history)
export const redo = (history: History): History => (canRedo(history) ? { ...history, at: history.at + 1 } : history)
