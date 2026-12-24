export const MAX_LENGTH = 4000

export type Token = { kind: "num" | "str" | "name" | "punct" | "end"; text: string; value?: number | string; at: number }

export class ExprError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ExprError"
  }
}

const PUNCT = ["||", "&&", "==", "!=", "<=", ">=", "<", ">", "!", "+", "-", "*", "/", "%", "?", ":", ".", "[", "]", "(", ")", ","]
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"' }
const NUMBER = /\d+(\.\d+)?([eE][+-]?\d+)?/y
const NAME = /[A-Za-z_][A-Za-z0-9_-]*/y

export function tokenize(source: string): Token[] {
  if (source.length > MAX_LENGTH) throw new ExprError(`expression is longer than ${MAX_LENGTH} characters`)
  const tokens: Token[] = []
  let i = 0
  while (i < source.length) {
    const c = source[i]!
    if (/\s/.test(c)) { i++; continue }
    const at = i
    if (c === "'" || c === '"') {
      let out = ""
      i++
      for (;;) {
        if (i >= source.length) throw new ExprError(`unterminated string at ${at}`)
        const d = source[i++]!
        if (d === c) break
        if (d !== "\\") { out += d; continue }
        const e = source[i++]
        if (e === undefined || !Object.hasOwn(ESCAPES, e)) throw new ExprError(`unknown escape at ${i - 2}`)
        out += ESCAPES[e]
      }
      tokens.push({ kind: "str", text: source.slice(at, i), value: out, at })
      continue
    }
    NUMBER.lastIndex = i
    const num = NUMBER.exec(source)
    if (num) {
      i += num[0].length
      const value = Number(num[0])
      if (!Number.isFinite(value)) throw new ExprError(`number too large at ${at}`)
      tokens.push({ kind: "num", text: num[0], value, at })
      continue
    }
    NAME.lastIndex = i
    const name = NAME.exec(source)
    if (name) {
      // A dash belongs to a name only between name characters, so that node ids like `run-tests` read as one.
      const text = name[0].replace(/-+$/, "")
      i += text.length
      tokens.push({ kind: "name", text, at })
      continue
    }
    const punct = PUNCT.find((p) => source.startsWith(p, i))
    if (!punct) throw new ExprError(`unexpected character ${JSON.stringify(c)} at ${at}`)
    i += punct.length
    tokens.push({ kind: "punct", text: punct, at })
  }
  tokens.push({ kind: "end", text: "end of expression", at: source.length })
  return tokens
}
