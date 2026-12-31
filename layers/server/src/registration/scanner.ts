import { connect } from 'node:net';

/*
 * Malware scanning of uploaded files. The app talks to a ClamAV daemon (clamd) over TCP with its INSTREAM command. A scanner
 * throws when it cannot tell, and the caller then keeps the file as not yet checked.
 */
export type ScanVerdict = 'clean' | 'infected';
export type ScanStatus = 'pending' | 'clean';

export interface FileScanner {
  scan(bytes: Uint8Array): Promise<ScanVerdict>;
}

export function createClamavScanner(address: string, timeoutMs = 15_000): FileScanner {
  const at = address.lastIndexOf(':');
  const host = address.slice(0, at);
  const port = Number(address.slice(at + 1));

  return {
    scan(bytes) {
      return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        const socket = connect({ host, port });
        socket.setTimeout(timeoutMs, () => socket.destroy(new Error('The malware scanner did not answer in time.')));
        socket.on('error', reject);
        socket.on('data', (chunk: Buffer) => chunks.push(chunk));
        socket.on('end', () => {
          const reply = Buffer.concat(chunks).toString('utf8').replace(/\0+$/, '').trim();
          if (reply === 'stream: OK') {
            resolve('clean');
          } else if (reply.endsWith(' FOUND')) {
            resolve('infected');
          } else {
            reject(new Error('The malware scanner gave no verdict.'));
          }
        });
        socket.on('connect', () => {
          const size = Buffer.alloc(4);
          size.writeUInt32BE(bytes.byteLength);
          // One chunk, then a zero length to end the stream. Files are at most 1 MB, well under clamd's limit.
          socket.write('zINSTREAM\0');
          socket.write(size);
          socket.write(bytes);
          socket.write(Buffer.alloc(4));
        });
      });
    },
  };
}
