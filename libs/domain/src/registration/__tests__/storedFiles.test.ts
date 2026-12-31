import { describe, expect, it } from 'vitest';
import { stripImageMetadata } from '../imageMetadata';
import { storedFileName } from '../uploadName';

const bytes = (...parts: (string | number[])[]): Uint8Array =>
  Uint8Array.from(parts.flatMap(p => (typeof p === 'string' ? [...p].map(c => c.charCodeAt(0)) : p)));
const text = (value: Uint8Array): string => String.fromCharCode(...value);

describe('stored file names', () => {
  it('takes the extension from the content, whatever the name said', () => {
    expect(storedFileName('immunization.bat', 'application/pdf')).toBe('immunization.pdf');
    expect(storedFileName('photo.jpeg', 'image/jpeg')).toBe('photo.jpg');
    expect(storedFileName('scan', 'image/png')).toBe('scan.png');
  });

  it('removes control and direction-changing characters and path separators', () => {
    expect(storedFileName('record\u202Efdp.exe', 'application/pdf')).toBe('recordfdp.pdf');
    expect(storedFileName('a\u0000\nb\u2066.pdf', 'application/pdf')).toBe('ab.pdf');
    expect(storedFileName('../x/y.pdf', 'application/pdf')).toBe('.._x_y.pdf');
    expect(storedFileName('\u202E', 'image/webp')).toBe('document.webp');
    expect(storedFileName('a'.repeat(300), 'application/pdf')).toHaveLength(255);
  });
});

/** A JPEG segment: marker, length, body. */
const segment = (marker: number, body: Uint8Array): number[] => [
  0xff,
  marker,
  (body.length + 2) >> 8,
  (body.length + 2) & 0xff,
  ...body,
];

describe('image metadata', () => {
  // Exif with two entries: orientation 6, and a GPS directory pointer followed by a marker string.
  const exif = bytes(
    'Exif\0\0',
    'MM',
    [0, 42, 0, 0, 0, 8, 0, 2],
    [0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0],
    [0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 38],
    [0, 0, 0, 0],
    'SYNTHETIC-GPS',
  );
  const scan = [0xff, 0xda, 0x00, 0x02, 0x12, 0xff, 0x00, 0x34, 0xff, 0xd9];
  const jpeg = bytes(
    [0xff, 0xd8],
    segment(0xe0, bytes('JFIF\0')),
    segment(0xe1, exif),
    segment(0xfe, bytes('SYNTHETIC-COMMENT')),
    scan,
    'SYNTHETIC-TRAILER',
  );

  it('removes position, comments and trailing data from a JPEG and keeps its orientation and picture', () => {
    const out = stripImageMetadata(jpeg, 'image/jpeg')!;
    expect(text(out)).not.toContain('SYNTHETIC');
    expect(text(out)).toContain('JFIF');
    expect([...out.slice(-scan.length)]).toEqual(scan);
    // The one entry left is Orientation = 6.
    expect(text(out)).toContain(text(bytes([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6])));
    expect(stripImageMetadata(out, 'image/jpeg')).toEqual(out);
  });

  it('removes text and Exif chunks from a PNG', () => {
    const chunk = (type: string, body: string) => bytes([0, 0, 0, body.length], type, body, [0, 0, 0, 0]);
    const head = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const png = bytes(
      head,
      [...chunk('IHDR', 'h')],
      [...chunk('tEXt', 'SYNTHETIC')],
      [...chunk('eXIf', 'SYNTHETIC')],
      [...chunk('IEND', '')],
    );
    const out = stripImageMetadata(png, 'image/png')!;
    expect(out).toEqual(bytes(head, [...chunk('IHDR', 'h')], [...chunk('IEND', '')]));
  });

  it('removes Exif and XMP chunks from a WebP and fixes its size', () => {
    const chunk = (type: string, body: string) => bytes(type, [body.length, 0, 0, 0], body, body.length % 2 ? [0] : []);
    const riff = (chunks: Uint8Array[]) => {
      const body = bytes('WEBP', ...chunks.map(c => [...c]));

      return bytes('RIFF', [body.length, 0, 0, 0], [...body]);
    };
    const webp = riff([chunk('VP8X', '\x0c\0\0\0\0\0\0\0\0\0'), chunk('VP8 ', 'pix'), chunk('EXIF', 'SYNTHETIC')]);
    expect(stripImageMetadata(webp, 'image/webp')).toEqual(
      riff([chunk('VP8X', '\0\0\0\0\0\0\0\0\0\0'), chunk('VP8 ', 'pix')]),
    );
  });

  it('refuses an image it cannot follow', () => {
    expect(stripImageMetadata(bytes([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]), 'image/jpeg')).toBeNull();
    expect(stripImageMetadata(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png')).toBeNull();
    expect(stripImageMetadata(bytes('RIFF', [200, 0, 0, 0], 'WEBP'), 'image/webp')).toBeNull();
  });
});
