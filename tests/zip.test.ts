import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { crc32, safeFileName, zipStream, type ZipEntry } from "@/lib/zip";

// The ZIP writer behind "download all cards": read back with a small reader
// of our own, and with the system's own unzip when there is one.

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Reads a ZIP the way a program does: the end record, then the directory, then each file. */
function readZip(zip: Uint8Array) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, "ends with the end-of-directory record");
  const count = view.getUint16(end + 10, true);
  assert.equal(view.getUint16(end + 8, true), count);
  const directoryEnd = view.getUint32(end + 16, true) + view.getUint32(end + 12, true);
  assert.equal(directoryEnd, end, "the directory runs right up to the end record");

  const files: { name: string; data: Buffer; crc: number }[] = [];
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    assert.equal(view.getUint16(at + 10, true), 0, "stored, not compressed");
    assert.equal(view.getUint16(at + 8, true) & 0x0800, 0x0800, "names are marked as UTF-8");
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = Buffer.from(zip.subarray(at + 46, at + 46 + nameLength)).toString("utf8");
    assert.equal(view.getUint32(local, true), 0x04034b50);
    assert.equal(view.getUint32(local + 14, true), crc, "same checksum in both places");
    assert.equal(view.getUint32(local + 22, true), size);
    const start = local + 30 + view.getUint16(local + 26, true);
    files.push({ name, data: Buffer.from(zip.subarray(start, start + size)), crc });
    at += 46 + nameLength;
  }
  assert.equal(at, directoryEnd);
  return files;
}

const entry = (name: string, data: string | Uint8Array): ZipEntry => ({
  name,
  data: typeof data === "string" ? new TextEncoder().encode(data) : data,
  modified: new Date(2026, 11, 15, 10, 30, 42),
});

describe("the checksum", () => {
  it("is CRC-32 as the standard defines it", () => {
    assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
    assert.equal(crc32(new Uint8Array()), 0);
    assert.equal(crc32(new TextEncoder().encode("a")), 0xe8b7be43);
  });
});

describe("zipStream", () => {
  it("writes files that read back exactly, in order, with names in any language", async () => {
    const binary = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 31) % 256);
    const zip = await bytesOf(
      zipStream([entry("Table 01 - Tunde Bakare.pdf", binary), entry("Table 02 - Ọlá Ṣọlá.pdf", "hello"), entry("empty.txt", "")]),
    );
    const files = readZip(zip);
    assert.deepEqual(files.map((f) => f.name), ["Table 01 - Tunde Bakare.pdf", "Table 02 - Ọlá Ṣọlá.pdf", "empty.txt"]);
    assert.ok(Buffer.from(binary).equals(files[0].data));
    assert.equal(files[1].data.toString(), "hello");
    assert.equal(files[2].data.length, 0);
    assert.deepEqual(files.map((f) => f.crc), [crc32(binary), crc32(new TextEncoder().encode("hello")), 0]);
  });

  it("makes a valid, empty ZIP from no files", async () => {
    const zip = await bytesOf(zipStream([]));
    assert.equal(zip.length, 22);
    assert.deepEqual(readZip(zip), []);
  });

  it("takes files from an async source one at a time, and handles hundreds", async () => {
    let made = 0;
    async function* source() {
      for (let i = 0; i < 500; i++) {
        made++;
        yield entry(`f${i}.txt`, `file number ${i}`);
      }
    }
    const reader = zipStream(source()).getReader();
    const chunks: Uint8Array[] = [];
    chunks.push((await reader.read()).value!); // the first file's header
    assert.ok(made < 5, `reading the start didn't make all the files (made ${made})`);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    assert.equal(made, 500);
    const files = readZip(Buffer.concat(chunks));
    assert.equal(files.length, 500);
    assert.deepEqual([files[0].name, files[499].name, files[499].data.toString()], ["f0.txt", "f499.txt", "file number 499"]);
  });

  it("errors the stream when the files fail to come, so a half ZIP never looks whole", async () => {
    async function* broken() {
      yield entry("one.txt", "1");
      throw new Error("the database went away");
    }
    await assert.rejects(bytesOf(zipStream(broken())), /the database went away/);
  });

  it("stops the source when the ZIP itself can't go on, not only when the download is cancelled", async () => {
    let closed = false;
    async function* source() {
      try {
        yield entry("x".repeat(70_000), "too long a name");
      } finally {
        closed = true;
      }
    }
    await assert.rejects(bytesOf(zipStream(source())), /too long/);
    assert.equal(closed, true);
  });

  it("stops asking for files when the download is cancelled", async () => {
    let closed = false;
    async function* source() {
      try {
        for (let i = 0; ; i++) yield entry(`f${i}.txt`, "x");
      } finally {
        closed = true;
      }
    }
    const reader = zipStream(source()).getReader();
    await reader.read();
    await reader.cancel();
    assert.equal(closed, true);
  });

  it("refuses a file name that can't be stored", async () => {
    await assert.rejects(bytesOf(zipStream([entry("é".repeat(40_000), "x")])), /too long/);
  });

  it("stores the time the way ZIP does (two-second steps from 1980)", async () => {
    const zip = await bytesOf(zipStream([entry("a.txt", "x")]));
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const time = view.getUint16(10, true);
    const date = view.getUint16(12, true);
    assert.deepEqual([time >> 11, (time >> 5) & 63, (time & 31) * 2], [10, 30, 42]);
    assert.deepEqual([(date >> 9) + 1980, (date >> 5) & 15, date & 31], [2026, 12, 15]);
  });

  const hasUnzip = spawnSync("unzip", ["-v"]).status === 0;
  it("is accepted by the system's own unzip, with every file intact", { skip: !hasUnzip && "unzip is not installed" }, async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "zip-test-"));
    try {
      const binary = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
      const file = path.join(dir, "cards.zip");
      writeFileSync(file, await bytesOf(zipStream([entry("Table 01 - A.pdf", binary), entry("Table 02 - Ọlá.pdf", "x")])));
      const test = spawnSync("unzip", ["-t", file], { encoding: "utf8" });
      assert.equal(test.status, 0, test.stdout + test.stderr);
      assert.match(test.stdout, /No errors detected/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("safeFileName", () => {
  it("keeps ordinary names, accents and Yorùbá letters", () => {
    assert.equal(safeFileName("Tunde Bakare"), "Tunde Bakare");
    assert.equal(safeFileName("Ọlá Ṣọlá"), "Ọlá Ṣọlá");
    assert.equal(safeFileName("Zoë O'Brien-Smith"), "Zoë O'Brien-Smith");
  });

  it("limits a name by bytes, not letters, and never cuts a letter from its tone marks", () => {
    const name = "Ọ̀lá".repeat(100); // 100 letters-with-marks, several bytes each
    const safe = safeFileName(name);
    assert.ok(Buffer.byteLength(safe) <= 180, `${Buffer.byteLength(safe)} bytes`);
    assert.ok(safe.length > 20, "still a useful name");
    assert.ok(safe.normalize("NFC").endsWith("á") || safe.endsWith("Ọ̀lá"), "ends on a whole letter");
    assert.equal(safe, safe.normalize("NFC"));
    assert.ok(Buffer.byteLength(`Table 03 - ${safe} (12).pdf`) < 255, "the whole file name fits");
  });

  it("removes path separators and characters a computer refuses, so a name can never leave its folder", () => {
    assert.equal(safeFileName("../../etc/passwd"), "etc passwd");
    assert.equal(safeFileName("a\\b:c*d?e\"f<g>h|i"), "a b c d e f g h i");
    assert.ok(!safeFileName("x/../y").includes("/"));
  });

  it("removes control, zero-width and direction-override characters", () => {
    assert.equal(safeFileName("Ada‮exe.pdf\u0000"), "Ada exe.pdf");
    assert.equal(safeFileName("A​da\n\tLove"), "A da Love");
  });

  it("never starts or ends with a dot or space, is limited in length, and falls back when nothing is left", () => {
    assert.equal(safeFileName("  ..hidden.. "), "hidden");
    assert.equal(safeFileName("x".repeat(500)).length, 180);
    assert.equal(safeFileName("///"), "file");
    assert.equal(safeFileName("", "Guest"), "Guest");
    assert.equal(safeFileName("...", "Guest"), "Guest");
  });
});
