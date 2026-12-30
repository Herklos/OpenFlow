// The sheets of a workbook in the order a person sees them: the converter writes a file for each, and their names say nothing of it.
import { inflateRawSync } from "node:zlib"

const MAX = 4 * 1024 * 1024

/** One file of a zip, found through the list at its end. Nothing when it is not a zip or the file is not there. */
function entry(zip: Buffer, wanted: string): string | undefined {
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"))
  if (end < 0 || end + 20 > zip.length) return
  let at = zip.readUInt32LE(end + 16)
  for (let n = zip.readUInt16LE(end + 10); n > 0 && at + 46 <= zip.length && zip.readUInt32LE(at) === 0x02014b50; n--) {
    const name = zip.toString("utf8", at + 46, at + 46 + zip.readUInt16LE(at + 28))
    if (name === wanted) {
      const from = zip.readUInt32LE(at + 42)
      const start = from + 30 + zip.readUInt16LE(from + 26) + zip.readUInt16LE(from + 28)
      const data = zip.subarray(start, start + zip.readUInt32LE(at + 20))
      const method = zip.readUInt16LE(at + 10)
      return (method === 0 ? data : method === 8 ? inflateRawSync(data, { maxOutputLength: MAX }) : Buffer.alloc(0)).toString("utf8")
    }
    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const plain = (text: string) => text.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d{1,7})|#x([0-9a-fA-F]{1,6}));/g, (all, name?: string, dec?: string, hex?: string) => {
  if (name) return ENTITIES[name]!
  const code = dec ? Number(dec) : Number.parseInt(hex!, 16)
  return code <= 0x10ffff ? String.fromCodePoint(code) : all
})

/** The names of the sheets, first to last; empty when the workbook does not say. */
export function sheetNames(workbook: Buffer): string[] {
  try {
    const text = entry(workbook, "xl/workbook.xml") ?? ""
    return [...text.matchAll(/<(?:\w+:)?sheet\s([^<>]*)>/g)].flatMap((tag) => {
      const name = /(?:^|\s)name\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tag[1]!)
      return name ? [plain(name[1] ?? name[2] ?? "")] : []
    })
  } catch { return [] }
}

/** Letters and digits only: a converter changes what a file name cannot hold. */
const key = (name: string) => name.normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, "_")

/** In the order of `names`, with their full names; what is not among them stays behind, as it came. */
export function inOrder<T extends { name: string }>(sheets: T[], names: string[]): T[] {
  const left = [...sheets]
  const take = (test: (one: T) => boolean) => { const i = left.findIndex(test); return i < 0 ? undefined : left.splice(i, 1)[0] }
  // Exact names first: "a b" and "a_b" can both be sheets.
  const found = names.map((name) => take((one) => one.name === name))
  const all = names.map((name, i) => { const one = found[i] ?? take((other) => key(other.name) === key(name)); return one && { ...one, name } })
  return [...all.filter((one): one is NonNullable<typeof one> => one !== undefined), ...left]
}
