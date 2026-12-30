// Adding amounts as they are written: 0.1 + 0.2 is 0.3, so two sides of an account compare as equal.

/** Digits and the power of ten they stand at: 12.5 is [125n, -1]. */
function decimal(n: number): [bigint, number] {
  const [mantissa, exponent = "0"] = String(n).split("e") as [string, string?]
  const [whole, part = ""] = mantissa.split(".") as [string, string?]
  return [BigInt(whole + part), Number(exponent) - part.length]
}

const places = (n: number): number => Math.max(0, -decimal(n)[1])

/** What only a computer's division or multiplication left behind the 15th digit goes; other long numbers stay. */
export function tidy(n: number): number {
  if (!Number.isFinite(n) || places(n) <= 10) return n
  const short = Number(n.toPrecision(15))
  return places(short) <= 10 ? short : n
}

export function add(numbers: number[]): number {
  // Whole numbers that stay whole need no care, and nothing helps a number that is none.
  const plain = numbers.reduce((total, n) => total + n, 0)
  if (!Number.isFinite(plain) || (Number.isSafeInteger(plain) && numbers.every(Number.isSafeInteger))) return plain
  const parts = numbers.map(decimal)
  const least = parts.reduce((low, [, at]) => Math.min(low, at), 0)
  const total = parts.reduce((sum, [digits, at]) => sum + digits * 10n ** BigInt(at - least), 0n)
  return tidy(Number(`${total}e${least}`))
}

/** Half away from zero, on the decimal digits, so that 1.005 gives 1.01. */
export function round(x: number, digits: number): number {
  if (!Number.isFinite(x)) return x
  const shift = (value: number, by: number) => {
    const [mantissa, exponent = "0"] = String(value).split("e")
    return Number(`${mantissa}e${Number(exponent) + by}`)
  }
  return Math.sign(x) * shift(Math.round(shift(Math.abs(x), digits)), -digits)
}
