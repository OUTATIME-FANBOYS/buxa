import { createServer, type Server } from 'node:net';
import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { pdfProblem } from './pdfActiveContent';
import { createClamavScanner } from './scanner';

const pdf = (body: string): Buffer => Buffer.from(`%PDF-1.7\n${body}\n%%EOF`, 'latin1');

describe('PDF content', () => {
  it('passes a plain PDF, including one whose binary streams spell such a name by chance', () => {
    expect(pdfProblem(pdf('1 0 obj << /Type /Catalog >> endobj'))).toBeNull();
    expect(pdfProblem(pdf('2 0 obj << /Length 6 >>\nstream\n/JS ()\nendstream endobj'))).toBeNull();
  });

  it('refuses scripts, launch actions and embedded files, however the name is spelled', () => {
    for (const name of ['/JavaScript', '/JS', '/Launch', '/EmbeddedFile', '/J#61vaScript']) {
      expect(pdfProblem(pdf(`1 0 obj << /S ${name} >> endobj`))).toBe('active-content');
    }
  });

  it('looks inside compressed object streams, and refuses what it cannot read', () => {
    const inside = deflateSync(Buffer.from('<< /S /JavaScript >>')).toString('latin1');
    const objects = (filter: string, body: string) =>
      pdf(`3 0 obj << /Type /ObjStm /Filter ${filter} >>\nstream\n${body}\nendstream endobj`);
    expect(pdfProblem(objects('/FlateDecode', inside))).toBe('active-content');
    expect(pdfProblem(objects('/LZWDecode', 'x'))).toBe('unreadable');
    expect(pdfProblem(objects('/FlateDecode', 'not deflate'))).toBe('unreadable');
    expect(pdfProblem(pdf('trailer << /Encrypt 4 0 R >>'))).toBe('unreadable');
  });
});

describe('ClamAV scanner', () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.close();
  });

  /** A stand-in clamd: reads one INSTREAM request and answers with `reply`. */
  async function daemon(reply: string, seen: Buffer[] = []): Promise<string> {
    server = createServer(socket => {
      socket.on('data', (chunk: Buffer) => {
        seen.push(chunk);
        if (Buffer.concat(seen).subarray(-4).equals(Buffer.alloc(4))) {
          socket.end(reply);
        }
      });
    });
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address();

    return `127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  }

  it('sends the bytes with INSTREAM and reads the verdict', async () => {
    const seen: Buffer[] = [];
    await expect(createClamavScanner(await daemon('stream: OK\0', seen)).scan(Buffer.from('abc'))).resolves.toBe(
      'clean',
    );
    expect(Buffer.concat(seen)).toEqual(
      Buffer.concat([Buffer.from('zINSTREAM\0'), Buffer.from([0, 0, 0, 3]), Buffer.from('abc'), Buffer.alloc(4)]),
    );
    server?.close();
    await expect(createClamavScanner(await daemon('stream: Eicar FOUND\0')).scan(Buffer.from('a'))).resolves.toBe(
      'infected',
    );
  });

  it('gives no verdict for an error reply or an unreachable daemon', async () => {
    await expect(
      createClamavScanner(await daemon('INSTREAM size limit exceeded. ERROR\0')).scan(Buffer.from('a')),
    ).rejects.toThrow('no verdict');
    await expect(createClamavScanner('127.0.0.1:1').scan(Buffer.from('a'))).rejects.toThrow();
  });
});
