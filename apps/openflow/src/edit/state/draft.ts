// Unsaved changes survive leaving the page, and come back only while the file on disk is unchanged.
export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">
export type Draft = { text: string; base: string }

const keyOf = (name: string) => `openflow.draft.${name}`

export function saveDraft(store: Store | undefined, name: string, draft: Draft): void {
  try { store?.setItem(keyOf(name), JSON.stringify(draft)) } catch { /* storage is full or off */ }
}

export function dropDraft(store: Store | undefined, name: string): void {
  try { store?.removeItem(keyOf(name)) } catch { /* storage is off */ }
}

/** The draft to offer: one that was made from this very version of the file and differs from it. */
export function findDraft(store: Store | undefined, name: string, base: string, source: string): Draft | undefined {
  try {
    const value = JSON.parse(store?.getItem(keyOf(name)) ?? "null") as Partial<Draft> | null
    if (value && typeof value.text === "string" && value.base === base && value.text !== source) return { text: value.text, base }
  } catch { /* not ours to read */ }
  return undefined
}
