// A small zip writer (TASKS-TEDI 129): what an .xlsx is, on the outside.
// Each entry is deflated with node:zlib and carries its CRC-32. The same
// entries and day give the same bytes.

import { deflateRawSync } from "node:zlib";

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  /** ASCII, "/" between folders. */
  name: string;
  data: Uint8Array;
}

/** A DOS day; the format begins in 1980. */
function dosDate(day: Date): number {
  const year = day.getUTCFullYear();
  if (!(year >= 1980 && year <= 2107)) return (1 << 5) | 1;
  return ((year - 1980) << 9) | ((day.getUTCMonth() + 1) << 5) | day.getUTCDate();
}

export function zip(entries: readonly ZipEntry[], day: Date): Uint8Array {
  const date = dosDate(day);
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    if (!/^[\x21-\x7e]+$/.test(e.name)) throw new Error(`a zip entry's name is ASCII: ${e.name}`);
    const name = Buffer.from(e.name, "latin1");
    const packed = deflateRawSync(e.data);
    // Shared by the entry's own header and the directory's.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // version needed: 2.0, deflate
    common.writeUInt16LE(0, 2); // flags
    common.writeUInt16LE(8, 4); // deflate
    common.writeUInt16LE(0, 6); // time
    common.writeUInt16LE(date, 8);
    common.writeUInt32LE(crc32(e.data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(e.data.length, 18);
    common.writeUInt16LE(name.length, 22);
    common.writeUInt16LE(0, 24); // extra
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), common, name, packed);

    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10); // comment, disk and attributes stay zero
    directory.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, name);
    offset += 30 + name.length + packed.length;
  }
  const size = directory.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Uint8Array.from(Buffer.concat([...parts, ...directory, end]));
}
