// The files a question names, shown beside it. Pure.
import type { NeedItem } from "../../../../../src/flow/web/contract.ts"
import { query } from "../../api/client.ts"
import { previewType } from "./files.ts"

export type Shown = NonNullable<NeedItem["request"]["shown"]>[number]
export type ShownAs = "picture" | "text" | "pdf" | "file" | "missing"

/** More text than this is read better in a program of its own. */
const TEXT_LIMIT = 200_000

export function shownAs(file: Shown): ShownAs {
  if (file.missing) return "missing"
  const type = (file.type ?? "").split(";")[0]!.trim().toLowerCase()
  if (previewType({ type })) return "picture"
  if (type === "application/pdf") return "pdf"
  return type === "text/plain" && (file.size ?? 0) <= TEXT_LIMIT ? "text" : "file"
}

/** Whether a question is easier to answer with its files and its fields next to each other: values were read from something that can be seen here. */
export const besideHelps = (request: Pick<NeedItem["request"], "shown" | "fields">): boolean =>
  Object.keys(request.fields).length > 0 && (request.shown ?? []).some((file) => ["picture", "text"].includes(shownAs(file)))

/** By number and never by path: the page can only ask for what the question named. */
export const shownAddress = (need: Pick<NeedItem, "run" | "node" | "index">, n: number): string =>
  `/runs/${encodeURIComponent(need.run)}/shown/${encodeURIComponent(need.node)}/${n}${query({ index: need.index })}`
