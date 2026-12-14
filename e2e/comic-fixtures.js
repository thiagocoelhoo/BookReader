import { crc32, deflateSync } from 'node:zlib';
import { ZipWriter, Uint8ArrayWriter, Uint8ArrayReader } from '@zip.js/zip.js';

function chunk(type, data) {
  const name = Buffer.from(type), length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}

function png(width, height, color) {
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) row.set(color(x, y), 1 + x * 3);
    rows.push(row);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

export function comicEntries() {
  return [
    ['pages/10.PNG', png(4, 6, () => [40, 180, 80])],
    ['pages/2.png', png(9, 6, x => x < 4 ? [30, 70, 210] : [230, 190, 20])],
    ['pages/1.png', png(4, 6, (_, y) => y < 3 ? [200, 40, 40] : [20, 150, 170])],
    ['__MACOSX/._1.png', Buffer.from('ignored')],
    ['ComicInfo.xml', Buffer.from('<ComicInfo/>')],
  ];
}

export async function cbz(entries = comicEntries()) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const [name, bytes] of entries) await writer.add(name, new Uint8ArrayReader(bytes));
  return Buffer.from(await writer.close());
}

// Valid RAR4 "store" archive, not a ZIP renamed to .cbr. This fixture exercises
// the actual UnRAR WASM reader without requiring a proprietary RAR compressor.
export function cbr(entries = comicEntries()) {
  const checksum = header => { header.writeUInt16LE(crc32(header.subarray(2)) & 65535); return header; };
  const main = Buffer.alloc(13); main[2] = 0x73; main.writeUInt16LE(13, 5);
  const parts = [Buffer.from([82, 97, 114, 33, 26, 7, 0]), checksum(main)];
  for (const [name, bytes] of entries) {
    const filename = Buffer.from(name), header = Buffer.alloc(32 + filename.length);
    header[2] = 0x74; header.writeUInt16LE(0x8000, 3); header.writeUInt16LE(header.length, 5);
    header.writeUInt32LE(bytes.length, 7); header.writeUInt32LE(bytes.length, 11); header[15] = 2;
    header.writeUInt32LE(crc32(bytes), 16); header[24] = 20; header[25] = 0x30;
    header.writeUInt16LE(filename.length, 26); header.writeUInt32LE(0x20, 28); filename.copy(header, 32);
    parts.push(checksum(header), bytes);
  }
  const end = Buffer.alloc(7); end[2] = 0x7b; end.writeUInt16LE(7, 5); parts.push(checksum(end));
  return Buffer.concat(parts);
}
