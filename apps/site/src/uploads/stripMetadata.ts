/**
 * Removes what a camera or editor writes into an image besides the picture: EXIF (which can hold a GPS position and the
 * device), XMP, comments, and anything after the end of the image. The one tag kept is the JPEG orientation, without which a
 * phone photo shows on its side. A file that is not a well-formed JPEG, PNG or WebP is refused.
 */
import { Refused } from '../userRules';

const bad = (): never => {
  throw new Refused('This image could not be read. Upload a JPEG, PNG or WebP file.');
};

/** A minimal EXIF segment that holds the orientation and nothing else. */
const orientationSegment = (value: number): Buffer =>
  Buffer.from([
    0xff,
    0xe1,
    0x00,
    0x22,
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00,
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08,
    0x00,
    0x01,
    0x01,
    0x12,
    0x00,
    0x03,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    value,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
  ]);

/** The orientation (1 to 8) in an EXIF segment's body, or 1. */
function orientationOf(body: Buffer): number {
  if (body.length < 14 || body.toString('latin1', 0, 6) !== 'Exif\0\0') {
    return 1;
  }
  const tiff = body.subarray(6);
  const little = tiff.toString('latin1', 0, 2) === 'II';
  const u16 = (at: number) => (at + 2 <= tiff.length ? (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at)) : 0);
  const u32 = (at: number) => (at + 4 <= tiff.length ? (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at)) : 0);
  const first = u32(4);
  for (let i = 0; i < u16(first); i += 1) {
    const entry = first + 2 + i * 12;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);

      return value >= 1 && value <= 8 ? value : 1;
    }
  }

  return 1;
}

function jpeg(file: Buffer): Buffer {
  const kept: Buffer[] = [file.subarray(0, 2)];
  let at = 2;
  while (at + 1 < file.length) {
    if (file[at] !== 0xff) {
      return bad();
    }
    const marker = file[at + 1] ?? 0;
    if (marker === 0xd9) {
      return Buffer.concat([...kept, file.subarray(at, at + 2)]);
    }
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (at + 4 > file.length) {
      return bad();
    }
    let end = at + 2 + file.readUInt16BE(at + 2);
    if (end > file.length) {
      return bad();
    }
    const body = file.subarray(at + 4, end);
    if (marker === 0xda) {
      // Picture data follows the scan header, up to the next marker that is not a stuffed byte or a restart.
      while (end + 1 < file.length) {
        const next = file[end + 1] ?? 0;
        if (file[end] === 0xff && next !== 0x00 && !(next >= 0xd0 && next <= 0xd7)) {
          break;
        }
        end += 1;
      }
    }
    const isIcc = marker === 0xe2 && body.toString('latin1', 0, 11) === 'ICC_PROFILE';
    const isMetadata = (marker >= 0xe1 && marker <= 0xef && marker !== 0xee && !isIcc) || marker === 0xfe;
    if (!isMetadata) {
      kept.push(file.subarray(at, end));
    } else if (marker === 0xe1 && orientationOf(body) !== 1) {
      kept.push(orientationSegment(orientationOf(body)));
    }
    at = end;
  }

  return bad();
}

const PNG_METADATA = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function png(file: Buffer): Buffer {
  const kept: Buffer[] = [file.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= file.length) {
    const end = at + 12 + file.readUInt32BE(at);
    const type = file.toString('latin1', at + 4, at + 8);
    if (end > file.length) {
      return bad();
    }
    if (!PNG_METADATA.has(type)) {
      kept.push(file.subarray(at, end));
    }
    if (type === 'IEND') {
      return Buffer.concat(kept);
    }
    at = end;
  }

  return bad();
}

function webp(file: Buffer): Buffer {
  const total = 8 + file.readUInt32LE(4);
  if (total > file.length) {
    return bad();
  }
  const kept: Buffer[] = [];
  let at = 12;
  while (at + 8 <= total) {
    const size = file.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2);
    const type = file.toString('latin1', at, at + 4);
    if (end > total) {
      return bad();
    }
    if (type !== 'EXIF' && type !== 'XMP ') {
      const chunk = Buffer.from(file.subarray(at, end));
      if (type === 'VP8X' && chunk.length > 8) {
        chunk[8] = (chunk[8] ?? 0) & ~0x0c; // the "has EXIF" and "has XMP" flags
      }
      kept.push(chunk);
    }
    at = end;
  }
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...kept]);
  const header = Buffer.from('RIFF\0\0\0\0', 'latin1');
  header.writeUInt32LE(body.length, 4);

  return Buffer.concat([header, body]);
}

export function stripMetadata(file: Buffer): Buffer {
  if (file[0] === 0xff && file[1] === 0xd8) {
    return jpeg(file);
  }
  if (file.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n') {
    return png(file);
  }
  if (file.toString('latin1', 0, 4) === 'RIFF' && file.toString('latin1', 8, 12) === 'WEBP') {
    return webp(file);
  }

  return bad();
}
