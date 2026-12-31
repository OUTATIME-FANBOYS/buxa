import { inflateSync } from 'node:zlib';

/*
 * Why a PDF cannot be accepted: it holds content that runs or carries another file, or it cannot be checked. This reads the
 * document's objects, including compressed object streams. It is a first check, not a malware scanner.
 */
export type PdfProblem = 'active-content' | 'unreadable';

const ACTIVE = /\/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia)(?![A-Za-z0-9])/;
/** A stream body follows its dictionary. Bodies are binary, so names are not searched for in them. */
const STREAM = />>\s*stream\r?\n([\s\S]*?)endstream/g;
const MAX_INFLATED = 8 * 1024 * 1024;

/** A name may spell any character as #xx. */
const decodeNames = (text: string): string =>
  text.replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

export function pdfProblem(bytes: Uint8Array): PdfProblem | null {
  const text = Buffer.from(bytes).toString('latin1');
  let structure = '';
  let from = 0;
  for (const match of text.matchAll(STREAM)) {
    const before = text.slice(from, match.index);
    structure += `${before}>>`;
    from = match.index + match[0].length;

    const dictionary = decodeNames(before.slice(before.lastIndexOf(' obj') + 1));
    if (/\/ObjStm(?![A-Za-z0-9])/.test(dictionary)) {
      // An object stream holds further objects. Only the usual compression is followed; anything else cannot be checked.
      if (!/\/Filter\s*\[?\s*\/FlateDecode\s*\]?/.test(dictionary) || /\/DecodeParms/.test(dictionary)) {
        return 'unreadable';
      }
      try {
        const body = Buffer.from(match[1], 'latin1');
        structure += inflateSync(body, { maxOutputLength: MAX_INFLATED }).toString('latin1');
      } catch {
        return 'unreadable';
      }
    }
  }
  const all = decodeNames(structure + text.slice(from));
  if (/\/Encrypt(?![A-Za-z0-9])/.test(all)) {
    return 'unreadable';
  }

  return ACTIVE.test(all) ? 'active-content' : null;
}
