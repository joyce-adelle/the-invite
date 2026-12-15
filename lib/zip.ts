// A ZIP file written as a stream, one file at a time, so a folder of hundreds
// of access cards never sits in memory at once. Files are stored as they are
// (not compressed: a PDF is already compressed), and each one is whole when it
// is written, so its size and checksum go in its header and nothing has to be
// patched afterwards. The format is the plain one every unzip tool reads: no
// ZIP64, so at most 65,535 files and 4 GB in all, which `zipStream` enforces.
// No Node or server imports, so it is easy to test.

export type ZipEntry = { name: string; data: Uint8Array; modified?: Date };

const MAX_ENTRIES = 0xffff;
const MAX_BYTES = 0xffffffff;
const UTF8_NAMES = 0x0800; // general purpose flag, bit 11
const VERSION = 20; // 2.0: stored files, directories not needed

// CRC-32 (the checksum a ZIP records for each file), from a table built once.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** MS-DOS time and date, which is what a ZIP stores. It can't show years before 1980 or seconds apart by one. */
function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

type Recorded = { name: Uint8Array; crc: number; size: number; offset: number; time: number; date: number };

const encoder = new TextEncoder();

/** A header or record, written field by field in the little-endian order ZIP uses. */
function record(size: number, write: (view: DataView) => void): Uint8Array {
  const bytes = new Uint8Array(size);
  write(new DataView(bytes.buffer));
  return bytes;
}

/**
 * Turns files into the bytes of a ZIP, in order. Read the stream to the end to
 * get a complete file; if the source of files throws, the stream errors, so a
 * truncated download is never mistaken for a whole one.
 */
export function zipStream(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): ReadableStream<Uint8Array> {
  const iterator = (Symbol.asyncIterator in entries ? entries[Symbol.asyncIterator]() : entries[Symbol.iterator]()) as
    | AsyncIterator<ZipEntry>
    | Iterator<ZipEntry>;
  const recorded: Recorded[] = [];
  let offset = 0;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        await write(controller);
      } catch (error) {
        // A failure here (too many files, too much data) never reaches cancel(): stop the source.
        await iterator.return?.();
        throw error;
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });

  async function write(controller: ReadableStreamDefaultController<Uint8Array>) {
    {
      const next = await iterator.next();

      if (!next.done) {
        const { name, data, modified = new Date() } = next.value;
        const nameBytes = encoder.encode(name);
        if (recorded.length >= MAX_ENTRIES) throw new Error("Too many files for a ZIP.");
        if (nameBytes.length > 0xffff) throw new Error("A file name is too long for a ZIP.");
        const stamp = dosDateTime(modified);
        const entry: Recorded = { name: nameBytes, crc: crc32(data), size: data.length, offset, ...stamp };
        if (offset + 30 + nameBytes.length + data.length > MAX_BYTES) throw new Error("Too much data for a ZIP.");

        const header = record(30 + nameBytes.length, (v) => {
          v.setUint32(0, 0x04034b50, true); // local file header
          v.setUint16(4, VERSION, true);
          v.setUint16(6, UTF8_NAMES, true);
          v.setUint16(8, 0, true); // stored
          v.setUint16(10, entry.time, true);
          v.setUint16(12, entry.date, true);
          v.setUint32(14, entry.crc, true);
          v.setUint32(18, entry.size, true); // compressed size
          v.setUint32(22, entry.size, true); // uncompressed size
          v.setUint16(26, nameBytes.length, true);
          v.setUint16(28, 0, true); // no extra field
        });
        header.set(nameBytes, 30);

        recorded.push(entry);
        offset += header.length + data.length;
        controller.enqueue(header);
        controller.enqueue(data);
        return;
      }

      // The directory of everything written, then the end record that says where it starts.
      const directoryStart = offset;
      let directorySize = 0;
      for (const entry of recorded) {
        const central = record(46 + entry.name.length, (v) => {
          v.setUint32(0, 0x02014b50, true); // central directory header
          v.setUint16(4, VERSION, true); // made by
          v.setUint16(6, VERSION, true); // needed to extract
          v.setUint16(8, UTF8_NAMES, true);
          v.setUint16(10, 0, true); // stored
          v.setUint16(12, entry.time, true);
          v.setUint16(14, entry.date, true);
          v.setUint32(16, entry.crc, true);
          v.setUint32(20, entry.size, true);
          v.setUint32(24, entry.size, true);
          v.setUint16(28, entry.name.length, true);
          // extra, comment, disk number, internal and external attributes: all zero
          v.setUint32(42, entry.offset, true);
        });
        central.set(entry.name, 46);
        directorySize += central.length;
        controller.enqueue(central);
      }
      controller.enqueue(
        record(22, (v) => {
          v.setUint32(0, 0x06054b50, true); // end of central directory
          v.setUint16(8, recorded.length, true);
          v.setUint16(10, recorded.length, true);
          v.setUint32(12, directorySize, true);
          v.setUint32(16, directoryStart, true);
        }),
      );
      controller.close();
    }
  }
}

/** Room for "Table 03 - " and ".pdf" or " (12).pdf" inside the usual 255 bytes. */
const MAX_NAME_BYTES = 180;

const FORBIDDEN = /[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿<>:"/\\|?*]/g;

/**
 * A name that is safe to put in a ZIP and to save to any computer: no path
 * separators or characters Windows refuses, no control or direction-override
 * characters, no leading or trailing dots and spaces, and a limited length.
 * Falls back to `fallback` when nothing is left.
 */
export function safeFileName(name: string, fallback = "file"): string {
  const cleaned = name.normalize("NFC").replace(FORBIDDEN, " ").replace(/\s+/g, " ").trim();
  // Most computers refuse a file name over 255 bytes, and a letter with tone marks
  // is several bytes. Count bytes, and cut between whole letters (never mid-mark).
  let kept = "";
  let bytes = 0;
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(cleaned)) {
    bytes += encoder.encode(segment).length;
    if (bytes > MAX_NAME_BYTES) break;
    kept += segment;
  }
  return kept.replace(/^[. ]+|[. ]+$/g, "") || fallback;
}
