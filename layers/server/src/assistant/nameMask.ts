/**
 * Keeps camper and household names out of the model. Each word that belongs to a known name becomes a placeholder before anything is
 * sent, and `restore` puts the real word back into what the model returns, on the server. So a room or instructor that shares a
 * camper's name is masked like any other text and still resolves.
 *
 * Matching is by whole word, ignoring case, accents and a trailing possessive, and on the parts of hyphenated or apostrophe names.
 * Not caught: misspellings, nicknames, initials, one-letter names, letters that have no accent to strip (ø, ł), names run into other
 * text (including Chinese or Japanese text without spaces), and people the camp has not recorded.
 */

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
const PLACEHOLDER = /\[person (\d+)\]/g;
const POSSESSIVE = /['’]s$/i;

const fold = (word: string): string => word.normalize('NFKD').replace(/\p{M}/gu, '').replaceAll('’', "'").toLowerCase();

const partsOf = (folded: string): string[] => folded.split(/['-]/).filter(part => part.length > 1);

export interface NameMask {
  mask(text: string): string;
  /** `mask` on every string in a value. Keys are left alone. */
  maskDeep<T>(value: T): T;
  /** The reverse, on every string in a value. */
  restore<T>(value: T): T;
}

function onStrings<T>(value: T, change: (text: string) => string): T {
  if (typeof value === 'string') {
    return change(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map(item => onStrings<unknown>(item, change)) as T;
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, onStrings<unknown>(inner, change)]),
    ) as T;
  }

  return value;
}

export function createNameMask(names: readonly string[]): NameMask {
  const known = new Set<string>();
  for (const name of names) {
    for (const [word] of name.matchAll(WORD)) {
      const folded = fold(word);
      for (const part of [folded, ...partsOf(folded)]) {
        if (part.length > 1) {
          known.add(part);
        }
      }
    }
  }
  const originals: string[] = [];

  const mask = (text: string): string =>
    text.replace(WORD, word => {
      const stem = word.replace(POSSESSIVE, '');
      const folded = fold(stem);
      if (!known.has(folded) && !partsOf(folded).some(part => known.has(part))) {
        return word;
      }
      let index = originals.indexOf(stem);
      if (index < 0) {
        index = originals.push(stem) - 1;
      }

      return `[person ${index + 1}]${word.slice(stem.length)}`;
    });

  return {
    mask,
    maskDeep: value => onStrings(value, mask),
    restore: value =>
      onStrings(value, text => text.replace(PLACEHOLDER, (found, n: string) => originals[Number(n) - 1] ?? found)),
  };
}
