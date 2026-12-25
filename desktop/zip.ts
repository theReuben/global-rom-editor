/** Rewrites a zip without unpacking it, so links and permissions survive on any host. */
import { crc32, deflateRawSync } from 'node:zlib'

export interface Entry { name: string; method: number; crc: number; size: number; full: number; attrs: number; madeBy: number; time: number; data: Buffer }

export function readZip(z: Buffer): Entry[] {
  let end = z.length - 22
  while (end >= 0 && z.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('The downloaded file is damaged.')
  const count = z.readUInt16LE(end + 10)
  let at = z.readUInt32LE(end + 16)
  const out: Entry[] = []
  for (let i = 0; i < count; i++) {
    if (z.readUInt32LE(at) !== 0x02014b50) throw new Error('The downloaded file is damaged.')
    const size = z.readUInt32LE(at + 20), nameLen = z.readUInt16LE(at + 28), local = z.readUInt32LE(at + 42)
    const start = local + 30 + z.readUInt16LE(local + 26) + z.readUInt16LE(local + 28)
    out.push({
      name: z.toString('utf8', at + 46, at + 46 + nameLen), madeBy: z.readUInt16LE(at + 4), method: z.readUInt16LE(at + 10), time: z.readUInt32LE(at + 12),
      crc: z.readUInt32LE(at + 16), size, full: z.readUInt32LE(at + 24), attrs: z.readUInt32LE(at + 38), data: z.subarray(start, start + size),
    })
    at += 46 + nameLen + z.readUInt16LE(at + 30) + z.readUInt16LE(at + 32)
  }
  return out
}

const NOW = (((2026 - 1980) << 25) | (1 << 21) | (1 << 16)) >>> 0
export function fileEntry(name: string, bytes: Uint8Array, mode = 0o644): Entry {
  const raw = Buffer.from(bytes), packed = deflateRawSync(raw), store = packed.length >= raw.length
  return { name, madeBy: 0x0314, method: store ? 0 : 8, time: NOW, crc: crc32(raw), size: store ? raw.length : packed.length, full: raw.length, attrs: ((0o100000 | mode) << 16) >>> 0, data: store ? raw : packed }
}

/** Pieces in order; kept separate so a 100 MB runtime isn't copied around. */
export function writeZip(entries: Entry[]): Buffer[] {
  const out: Buffer[] = [], dir: Buffer[] = []
  let at = 0
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8')
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0); common.writeUInt16LE(0x0800, 2); common.writeUInt16LE(e.method, 4); common.writeUInt32LE(e.time, 6)
    common.writeUInt32LE(e.crc, 10); common.writeUInt32LE(e.size, 14); common.writeUInt32LE(e.full, 18); common.writeUInt16LE(name.length, 22)
    const head = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, name])
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(e.attrs, 6); tail.writeUInt32LE(at, 10)
    const made = Buffer.alloc(2)
    made.writeUInt16LE(e.madeBy)
    dir.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2]), made, common, tail, name]))
    out.push(head, e.data)
    at += head.length + e.data.length
  }
  const cd = Buffer.concat(dir), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16)
  return [...out, cd, end]
}
