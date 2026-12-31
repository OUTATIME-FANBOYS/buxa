import { describe, expect, it } from 'vitest';

// The site is a separate app that the root type check does not cover, so its plain modules are loaded by path.
const load = async <T>(path: string) => (await import(/* @vite-ignore */ `../apps/site/${path}`)) as T;

type Hook = (args: Record<string, unknown>) => unknown;
const rules =
  await load<Record<'refusePublicCreate' | 'keepOwnRole' | 'keepOwnAccount' | 'ownersOnly' | 'selfOrOwner', Hook>>(
    'src/userRules',
  );
const { stripMetadata } = await load<{ stripMetadata: (file: Buffer) => Buffer }>('src/uploads/stripMetadata');
const { SECURITY_HEADERS } = await load<{ SECURITY_HEADERS: { key: string; value: string }[] }>('config/headers');

const owner = { id: 1, role: 'owner' };
const editor = { id: 2, role: 'editor' };
const as = (user: unknown, more: object = {}) => ({ req: { user, context: {} }, ...more });

describe('website CMS users', () => {
  it('nobody signed out creates an account, except the seed script', () => {
    expect(() => rules.refusePublicCreate({ operation: 'create', req: { context: {} } })).toThrow('added by an owner');
    expect(() =>
      rules.refusePublicCreate({ operation: 'create', req: { context: { seedOwner: true } } }),
    ).not.toThrow();
  });

  it('only an owner manages users; an editor reaches only their own account', () => {
    expect(rules.ownersOnly(as(editor))).toBe(false);
    expect(rules.ownersOnly(as(owner))).toBe(true);
    expect(rules.selfOrOwner(as(editor))).toEqual({ id: { equals: 2 } });
    expect(rules.selfOrOwner(as(undefined))).toBe(false);
  });

  it('an owner cannot delete or demote themselves, so one always remains', () => {
    expect(() => rules.keepOwnAccount(as(owner, { id: '1' }))).toThrow('Another owner');
    expect(() => rules.keepOwnAccount(as(owner, { id: 2 }))).not.toThrow();
    expect(() => rules.keepOwnRole(as(owner, { data: { role: 'editor' }, originalDoc: owner }))).toThrow(
      'Another owner',
    );
    expect(() => rules.keepOwnRole(as(owner, { data: { role: 'owner' }, originalDoc: owner }))).not.toThrow();
  });
});

const segment = (marker: number, body: Buffer) => {
  const length = Buffer.alloc(2);
  length.writeUInt16BE(body.length + 2);

  return Buffer.concat([Buffer.from([0xff, marker]), length, body]);
};
/** A big-endian EXIF body with one orientation tag, followed by a marker standing for a GPS position. */
const exif = (orientation: number) =>
  Buffer.concat([
    Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0', 'latin1'),
    Buffer.from([orientation, 0, 0, 0, 0, 0, 0]),
    Buffer.from('GPS-MARKER'),
  ]);
const jpeg = (orientation: number) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe1, exif(orientation)),
    segment(0xfe, Buffer.from('COMMENT-MARKER')),
    segment(0xda, Buffer.from([1, 2])),
    Buffer.from([0x11, 0xff, 0x00, 0x22, 0xff, 0xd9]),
    Buffer.from('TRAILING-MARKER'),
  ]);

const pngChunk = (type: string, body: string) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);

  return Buffer.concat([length, Buffer.from(type + body, 'latin1'), Buffer.alloc(4)]);
};

describe('website uploads', () => {
  it('removes JPEG metadata and trailing bytes, keeping the picture and its orientation', () => {
    const out = stripMetadata(jpeg(6));
    expect(out.toString('latin1')).not.toMatch(/MARKER/);
    expect(out.includes(Buffer.from([0x11, 0xff, 0x00, 0x22, 0xff, 0xd9]))).toBe(true);
    expect(out.includes(Buffer.from([0x01, 0x12, 0x00, 0x03, 0, 0, 0, 1, 0, 6]))).toBe(true);
    expect(stripMetadata(jpeg(1)).includes(Buffer.from('Exif'))).toBe(false);
  });

  it('removes PNG and WebP metadata', () => {
    const png = Buffer.concat([
      Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
      pngChunk('IHDR', 'header'),
      pngChunk('eXIf', 'GPS-MARKER'),
      pngChunk('tEXt', 'TEXT-MARKER'),
      pngChunk('IEND', ''),
    ]);
    expect(stripMetadata(png).toString('latin1')).not.toMatch(/MARKER/);

    const riff = (chunks: Buffer) => {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(chunks.length + 4);

      return Buffer.concat([Buffer.from('RIFF'), size, Buffer.from('WEBP'), chunks]);
    };
    const chunk = (type: string, body: string) => {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(body.length);

      return Buffer.concat([Buffer.from(type), size, Buffer.from(body)]);
    };
    const out = stripMetadata(riff(Buffer.concat([chunk('VP8 ', 'pixels'), chunk('EXIF', 'GPS-MARKER')])));
    expect(out.toString('latin1')).not.toMatch(/MARKER/);
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
  });

  it('refuses a file that is not a readable image', () => {
    expect(() => stripMetadata(Buffer.from('<script></script>'))).toThrow('could not be read');
    expect(() => stripMetadata(jpeg(1).subarray(0, 12))).toThrow('could not be read');
  });
});

describe('website headers', () => {
  it('forbid framing and type sniffing', () => {
    const headers = Object.fromEntries(SECURITY_HEADERS.map(h => [h.key, h.value]));
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
  });
});
