import { readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import type { ImagePayload } from "./types.js";
import { APA } from "./styles.js";

// Images are sized in px at 96 dpi; content width is 6.5in → 624px.
const MAX_DISPLAY_WIDTH = Math.round((APA.PAGE_WIDTH_CONTENT / 1440) * 96);

interface NaturalSize {
  type: ImagePayload["type"];
  width: number;
  height: number;
}

export function loadImage(src: string, baseDir: string | undefined): ImagePayload | null {
  if (/^https?:\/\//i.test(src)) {
    // Remote images are not embedded; caller falls back to a text placeholder.
    return null;
  }
  const path = baseDir ? resolve(baseDir, src) : resolve(src);
  const data = readFileSync(path);
  const natural = parseSize(path, data);
  if (!natural) {
    throw new Error(`Unsupported image format: ${src}`);
  }
  const scale = Math.min(1, MAX_DISPLAY_WIDTH / natural.width);
  return {
    data,
    type: natural.type,
    width: Math.round(natural.width * scale),
    height: Math.round(natural.height * scale),
  };
}

function parseSize(path: string, data: Buffer): NaturalSize | null {
  const ext = extname(path).toLowerCase();
  switch (ext) {
    case ".png":
      return parsePng(data);
    case ".jpg":
    case ".jpeg":
      return parseJpeg(data);
    case ".gif":
      return parseGif(data);
    case ".bmp":
      return parseBmp(data);
    default:
      return sniff(data) ?? null;
  }
}

// No recognized extension — sniff by magic bytes.
function sniff(data: Buffer): NaturalSize | null {
  return parsePng(data) ?? parseGif(data) ?? parseBmp(data) ?? parseJpeg(data);
}

function parsePng(data: Buffer): NaturalSize | null {
  if (
    data.length < 24 ||
    !data
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return null;
  }
  // IHDR: width at offset 16, height at 20, big-endian
  return { type: "png", width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

function parseGif(data: Buffer): NaturalSize | null {
  if (data.length < 10 || data.subarray(0, 3).toString("ascii") !== "GIF") {
    return null;
  }
  return { type: "gif", width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
}

function parseBmp(data: Buffer): NaturalSize | null {
  if (data.length < 26 || data[0] !== 0x42 || data[1] !== 0x4d) {
    return null;
  }
  return {
    type: "bmp",
    width: Math.abs(data.readInt32LE(18)),
    height: Math.abs(data.readInt32LE(22)),
  };
}

function parseJpeg(data: Buffer): NaturalSize | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 9 < data.length) {
    if (data[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = data[offset + 1];
    // SOF0-SOF15 markers except DHT (C4), JPG (C8), DAC (CC) carry dimensions
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      return {
        type: "jpg",
        height: data.readUInt16BE(offset + 5),
        width: data.readUInt16BE(offset + 7),
      };
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) {
      offset += 2;
    } else {
      offset += 2 + data.readUInt16BE(offset + 2);
    }
  }
  return null;
}
