// Words as the index sees them: case and accents folded, simple endings of English, French, Spanish and German removed.

export const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss").replace(/œ/g, "oe").replace(/æ/g, "ae")

/** Not a linguist: what matters is that a word and its plural or verb form usually end up the same. */
export function stem(word: string): string {
  if (word.length < 4 || /\d/.test(word)) return word
  let out = word
  if (/ie[sd]$/.test(out) && out.length > 4) out = `${out.slice(0, -3)}y`
  else if (out.endsWith("aux") && out.length > 4) out = `${out.slice(0, -3)}al`
  else if (/(eu|ou)x$/.test(out) || (out.endsWith("s") && !out.endsWith("ss"))) out = out.slice(0, -1)
  if (out.endsWith("ing") && out.length >= 6) out = out.slice(0, -3).replace(/([bdgmnprt])\1$/, "$1")
  else if (out.endsWith("ed") && out.length >= 5) out = out.slice(0, -2).replace(/([bdgmnprt])\1$/, "$1")
  else if (out.endsWith("en") && out.length >= 5) out = out.slice(0, -2)
  // French past participles: facturée as facturé.
  if (out.endsWith("ee") && out.length >= 7) return out.slice(0, -2)
  return out.endsWith("e") && out.length >= 4 ? out.slice(0, -1) : out
}

const words = (text: string) => (fold(text).match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length > 1 || /\d/.test(word))

export const terms = (text: string): string[] => words(text).map(stem)

const COMMON = new Set((
  "the an and or of to in on for is are be was it its this that with as at by from can do does how what when where why who which my our your we you they he she not no if " +
  "le la les un une des du de et ou est sont que qui quoi dans pour par sur avec ce cette ces comment quand je tu il elle nous vous ils mon ma mes au aux ne pas " +
  "el los las una unos unas del y es son como cuando donde por para con su sus mi se lo al " +
  "der die das den dem ein eine einen und oder ist sind wie was wann wo ich du er sie wir ihr mit von zu im am nicht"
).split(" "))

/** The terms of a question, without the words every text holds, unless it has no others. */
export function queryTerms(query: string): string[] {
  const all = words(query)
  const telling = all.filter((word) => !COMMON.has(word))
  return [...new Set((telling.length ? telling : all).map(stem))]
}
