import type { AttachmentContentType } from './documents';

/*
 * Removes what a camera or editor adds to an image beside the picture: position, device, dates, comments and anything appended
 * after the end. Pure: no decoding, so the pixels are unchanged. A JPEG keeps its orientation, so a photo still shows upright.
 * Returns null for an image whose structure cannot be followed: it is refused rather than stored with its metadata.
 */
const latin1 = (bytes: Uint8Array, from: number, to: number): string =>
  String.fromCharCode(...bytes.subarray(from, to));

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }

  return out;
}

/** The orientation (2 to 8) in an Exif segment's first directory, or null when it is upright or unreadable. */
function orientationOf(segment: Uint8Array): number | null {
  // FF E1, length, "Exif\0\0", then a TIFF header.
  if (latin1(segment, 4, 10) !== 'Exif\0\0') {
    return null;
  }
  const tiff = segment.subarray(10);
  if (tiff.length < 8) {
    return null;
  }
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const little = tiff[0] === 0x49;
  const directory = view.getUint32(4, little);
  if (directory + 2 > tiff.length) {
    return null;
  }
  const entries = view.getUint16(directory, little);
  for (let i = 0; i < entries && directory + 14 + i * 12 <= tiff.length; i += 1) {
    const entry = directory + 2 + i * 12;
    if (view.getUint16(entry, little) === 0x0112) {
      const value = view.getUint16(entry + 8, little);

      return value >= 2 && value <= 8 ? value : null;
    }
  }

  return null;
}

/** An Exif segment that holds the orientation and nothing else. */
const orientationSegment = (value: number): Uint8Array =>
  Uint8Array.from([
    ...[0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00], // APP1, length 34, "Exif\0\0"
    ...[0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08], // big-endian TIFF, directory at 8
    ...[0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, value, 0x00, 0x00], // one entry: Orientation
    ...[0x00, 0x00, 0x00, 0x00], // no further directory
  ]);

function stripJpeg(bytes: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) {
      return null;
    }
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd9) {
      return join([...parts, bytes.subarray(at, at + 2)]);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(bytes.subarray(at, at + 2));
      at += 2;
      continue;
    }
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    let end = at + 2 + length;
    if (!(length >= 2) || end > bytes.length) {
      return null;
    }
    const segment = bytes.subarray(at, end);
    if (marker === 0xe1) {
      const orientation = orientationOf(segment);
      if (orientation !== null) {
        parts.push(orientationSegment(orientation));
      }
    } else if (
      // Kept among the application segments: JFIF (E0), a colour profile (E2) and Adobe's colour transform (EE).
      marker === 0xfe ||
      (marker >= 0xe0 &&
        marker <= 0xef &&
        marker !== 0xe0 &&
        marker !== 0xee &&
        !(marker === 0xe2 && latin1(segment, 4, 15) === 'ICC_PROFILE'))
    ) {
      // dropped
    } else {
      if (marker === 0xda) {
        // The compressed picture follows the scan header, up to the next marker that is not a stuffed byte or a restart.
        while (
          end + 1 < bytes.length &&
          !(bytes[end] === 0xff && bytes[end + 1] !== 0x00 && !(bytes[end + 1] >= 0xd0 && bytes[end + 1] <= 0xd7))
        ) {
          end += 1;
        }
      }
      parts.push(bytes.subarray(at, end));
    }
    at = end;
  }

  return null;
}

const PNG_METADATA = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function stripPng(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + view.getUint32(at);
    const type = latin1(bytes, at + 4, at + 8);
    if (end > bytes.length) {
      return null;
    }
    if (!PNG_METADATA.has(type)) {
      parts.push(bytes.subarray(at, end));
    }
    if (type === 'IEND') {
      return join(parts);
    }
    at = end;
  }

  return null;
}

function stripWebp(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffEnd = bytes.length >= 12 ? 8 + view.getUint32(4, true) : 0;
  if (riffEnd < 12 || riffEnd > bytes.length) {
    return null;
  }
  const parts: Uint8Array[] = [];
  let at = 12;
  while (at + 8 <= riffEnd) {
    const size = view.getUint32(at + 4, true);
    const end = at + 8 + size + (size % 2);
    const type = latin1(bytes, at, at + 4);
    if (end > riffEnd) {
      return null;
    }
    if (type === 'VP8X') {
      const chunk = bytes.slice(at, end);
      chunk[8] &= ~0x0c; // the Exif and XMP flags
      parts.push(chunk);
    } else if (type !== 'EXIF' && type !== 'XMP ') {
      parts.push(bytes.subarray(at, end));
    }
    at = end;
  }
  const body = join(parts);
  const header = bytes.slice(0, 12);
  new DataView(header.buffer).setUint32(4, body.length + 4, true);

  return join([header, body]);
}

export function stripImageMetadata(bytes: Uint8Array, contentType: AttachmentContentType): Uint8Array | null {
  switch (contentType) {
    case 'image/jpeg':
      return stripJpeg(bytes);
    case 'image/png':
      return stripPng(bytes);
    case 'image/webp':
      return stripWebp(bytes);
    case 'application/pdf':
      return bytes;
  }
}
