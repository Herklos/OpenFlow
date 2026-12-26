// What a picture is, from its first bytes. Nothing is decoded.

export type Picture = { type: string; width?: number; height?: number }

const ascii = (data: Buffer, from: number, to: number) => data.toString("latin1", from, to)

function jpeg(data: Buffer): Picture {
  for (let at = 2; at + 9 < data.length && data[at] === 0xff;) {
    const marker = data[at + 1]!
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { type: "image/jpeg", height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) }
    at += 2 + data.readUInt16BE(at + 2)
  }
  return { type: "image/jpeg" }
}

export function sniffImage(data: Buffer): Picture | undefined {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47) return { type: "image/png", width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
  if (data[0] === 0xff && data[1] === 0xd8) return jpeg(data)
  if (data.length > 10 && ascii(data, 0, 4) === "GIF8") return { type: "image/gif", width: data.readUInt16LE(6), height: data.readUInt16LE(8) }
  if (data.length > 16 && ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 12) === "WEBP") return { type: "image/webp" }
}
