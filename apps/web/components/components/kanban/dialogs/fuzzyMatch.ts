/*
 * Matches a typed search against people's names for the project picker. No dependency: a small matcher with four tiers,
 * best first:
 *   0  the name starts with the typed text ("tom" -> "Tom Achebe")
 *   1  a later word of the name starts with it ("tom" -> "Ana Tomsen")
 *   2  every typed character appears in the name, in order ("rsa" -> "Rosa Delgado")
 *   3  a typo of one edit against a word of 5 or more letters, for a typed text of 4 or more letters
 *      ("lindqist" -> "Hannah Lindqvist"); each word is compared whole and as the same-length prefix
 * Matching ignores case and accents. Within a tier, names sort A to Z. An empty search matches everyone, A to Z.
 */

export interface Named {
  name: string;
}

const TYPO_MIN_QUERY = 4;
const TYPO_MIN_WORD = 5;

/** Lowercase, accents removed, runs of spaces collapsed, trimmed. */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const wordsOf = (normalized: string) => normalized.split(/[^\p{L}\p{N}]+/u).filter(word => word !== '');

/** Edit distance between two strings (insert, delete, substitute each cost 1). */
export function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }

  return previous[b.length];
}

function isSubsequence(query: string, name: string): boolean {
  let next = 0;
  for (const ch of name) {
    if (ch === query[next]) {
      next++;
      if (next === query.length) {
        return true;
      }
    }
  }

  return next === query.length;
}

/**
 * The tier a name matches at (0 best, 3 weakest), or null when it does not match. An empty search matches every name at tier 0.
 */
export function matchTier(search: string, name: string): number | null {
  const query = normalizeText(search);
  if (query === '') {
    return 0;
  }
  const normalized = normalizeText(name);
  if (normalized.startsWith(query)) {
    return 0;
  }
  const words = wordsOf(normalized);
  if (words.slice(1).some(word => word.startsWith(query))) {
    return 1;
  }
  if (isSubsequence(query, normalized)) {
    return 2;
  }
  if (!query.includes(' ') && query.length >= TYPO_MIN_QUERY) {
    const typo = words.some(
      word =>
        word.length >= TYPO_MIN_WORD &&
        (editDistance(query, word) <= 1 || editDistance(query, word.slice(0, query.length)) <= 1),
    );
    if (typo) {
      return 3;
    }
  }

  return null;
}

/** The people who match the search, best tier first, then A to Z. */
export function rankByName<T extends Named>(search: string, people: readonly T[]): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  const ranked: { person: T; tier: number }[] = [];
  for (const person of people) {
    const tier = matchTier(search, person.name);
    if (tier !== null) {
      ranked.push({ person, tier });
    }
  }

  return ranked.sort((a, b) => a.tier - b.tier || byName(a.person, b.person)).map(entry => entry.person);
}
