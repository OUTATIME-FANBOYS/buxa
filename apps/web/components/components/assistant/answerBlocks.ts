/**
 * The small part of Markdown an answer may use: paragraphs, bullet lists and **bold**. Anything else stays as the text it is, so a
 * model's reply can never become markup.
 */

export interface Span {
  text: string;
  bold: boolean;
}

export type Block = { kind: 'paragraph'; spans: Span[] } | { kind: 'list'; items: Span[][] };

const BULLET = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/;
const HEADING = /^\s*#{1,6}\s+/;

function spansOf(text: string): Span[] {
  // Splitting on a captured group puts the bold text at the odd places.
  return text
    .split(/\*\*(.+?)\*\*/)
    .map((part, i) => ({ text: part, bold: i % 2 === 1 }))
    .filter(span => span.text.length > 0);
}

export function answerBlocks(answer: string): Block[] {
  const blocks: Block[] = [];
  for (const line of answer.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    if (BULLET.test(line)) {
      const item = spansOf(line.replace(BULLET, '').trim());
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'list') {
        last.items.push(item);
      } else {
        blocks.push({ kind: 'list', items: [item] });
      }
    } else {
      const text = line.replace(HEADING, '').trim();
      blocks.push({ kind: 'paragraph', spans: HEADING.test(line) ? [{ text, bold: true }] : spansOf(text) });
    }
  }

  return blocks;
}
