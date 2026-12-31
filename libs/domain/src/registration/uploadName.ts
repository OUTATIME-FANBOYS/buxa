import type { AttachmentContentType } from './documents';

/*
 * The name a stored file is kept and downloaded under. The extension always comes from the file's first bytes, so a name cannot
 * claim another type, and control and direction-changing characters are removed, so a name reads the way it is stored.
 */
const EXTENSIONS: Record<AttachmentContentType, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_NAME = 255;

export function storedFileName(name: string, contentType: AttachmentContentType): string {
  const extension = `.${EXTENSIONS[contentType]}`;
  // Control, format (which holds the bidirectional marks), line separator, surrogate and unassigned characters, and path separators.
  const clean = name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/[/\\]/g, '_');
  const dot = clean.lastIndexOf('.');
  const stem = [...(dot > 0 ? clean.slice(0, dot) : clean).trim()].slice(0, MAX_NAME - extension.length).join('');

  return `${/[^.\s]/.test(stem) ? stem.trimEnd() : 'document'}${extension}`;
}
