/**
 * Removes phone numbers from text bound for the model. Dates, times, year ranges and ids are set aside first, so only what is left is
 * looked at, and a run of digits counts only in a phone's shape.
 *
 * Not caught: numbers written in words or with letters (1-800-FLOWERS), split by slashes, commas or other words, in non-Latin
 * digits, shorter than seven digits, and local numbers shaped like two times or two years ("0900-1000", "2015-2020").
 */

const TIME = String.raw`(?:[01]\d|2[0-3])[.h]?[0-5]\d`;
const YEAR = String.raw`(?:19|20)\d\d`;
const MONTH = String.raw`(?:0?[1-9]|1[0-2])`;
const DAY = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
/** Not part of a longer run of digits, so `01.23.45.67.89` is not read as a date. */
const alone = (pattern: string): string => String.raw`(?<![\d+]|\d[.\-])(?:${pattern})(?!\d|[.\-]\d)`;

const KEEP = new RegExp(
  `(${[
    String.raw`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`,
    alone(String.raw`${YEAR}([-./ ])${MONTH}\2${DAY}`),
    alone(String.raw`${DAY}([-./])${MONTH}\3(?:${YEAR}|\d\d)`),
    alone(String.raw`${YEAR} ?[-–] ?${YEAR}`),
    alone(String.raw`${TIME} ?[-–] ?${TIME}`),
    String.raw`\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?`,
  ].join('|')})`,
  'gi',
);

/** A stretch of digits with the separators people put in phone numbers. */
const RUN = /(?<![\p{L}\d])\+? ?\(?\d(?:[\d()]|[ \u00a0.\-–]{1,3}(?=[\d(]))*/gu;

function isPhone(text: string): boolean {
  const groups = text.match(/\d+/g) ?? [];
  const sizes = groups.map(group => group.length);
  const digits = sizes.reduce((sum, size) => sum + size, 0);
  if (digits < 7 || digits > 15) {
    return false;
  }
  // A short last group after longer ones is the next number ("0412 345 678 12 places"), not part of this one.
  const last = sizes[sizes.length - 1] ?? 0;
  const whole = last >= 3 || (last === 2 && sizes.slice(1).every(size => size === 2));
  const shape = sizes.join('-');

  return (
    sizes.length === 1 ||
    (text.startsWith('+') && whole) ||
    (/^\(?0/.test(text) && digits >= 8 && whole) ||
    (/^\(\d+\)/.test(text) && whole) ||
    /^(?:1-)?3-3-4$/.test(shape) ||
    shape === '3-4' ||
    shape === '4-4' ||
    (digits >= 10 && whole && sizes.filter(size => size >= 3).length >= 2 && sizes.every(size => size >= 2))
  );
}

/** Within one run, takes the longest phone starting at each group, so a number next to an age or a count leaves it in place. */
function redactRun(run: string): string {
  const groups = [...run.matchAll(/\+? ?\(?\d+\)?/g)];
  let out = '';
  let done = 0;
  for (let i = 0; i < groups.length; i += 1) {
    const from = groups[i]?.index ?? 0;
    for (let j = groups.length - 1; j >= i; j -= 1) {
      const to = (groups[j]?.index ?? 0) + (groups[j]?.[0].length ?? 0);
      const candidate = run.slice(from, to).trim();
      if (isPhone(candidate)) {
        out += `${run.slice(done, run.indexOf(candidate, from))}[phone removed]`;
        done = to;
        i = j;
        break;
      }
    }
  }

  return out + run.slice(done);
}

export function redactPhones(text: string): string {
  let out = '';
  let from = 0;
  for (const match of text.matchAll(KEEP)) {
    out += text.slice(from, match.index).replace(RUN, redactRun) + match[0];
    from = match.index + match[0].length;
  }

  return out + text.slice(from).replace(RUN, redactRun);
}
