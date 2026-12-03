/*
 * The pure rules behind the "Add filter" bar. The URL is the source of truth: the bar reads its values from the address and
 * writes them back by replacing it, so refresh and back keep every filter. Nothing here touches React or the router.
 */

/** The applied values, keyed by URL parameter name. A blank value means "not applied" (the "All" choice). */
export type FilterValues = Readonly<Record<string, string>>;

export interface FilterOption {
  value: string;
  label: string;
}

/** A filter that picks one value. `options` may read the other values, so a class list can follow the session. */
export interface ChoiceFilterKind {
  type: 'choice';
  /** The URL parameter, and the key of the value in `FilterValues`. */
  param: string;
  label: string;
  options: (values: FilterValues) => readonly FilterOption[];
  /** Runs after a choice changes, to keep the other values consistent (for example, a class from another session). */
  adjust?: (values: FilterValues) => FilterValues;
}

/** A date range: a from and a to date, applied together, shown as one chip. */
export interface RangeFilterKind {
  type: 'range';
  label: string;
  fromParam: string;
  toParam: string;
}

export type FilterKind = ChoiceFilterKind | RangeFilterKind;

/** A list longer than this gets a "Filter to..." search above its values. */
export const SEARCH_THRESHOLD = 8;

/** The parameter names a kind owns (one for a choice, two for a range). */
export function paramsOf(kind: FilterKind): readonly string[] {
  return kind.type === 'choice' ? [kind.param] : [kind.fromParam, kind.toParam];
}

/** A kind's stable key: its URL parameter (the from parameter for a range). */
export function keyOf(kind: FilterKind): string {
  return kind.type === 'choice' ? kind.param : kind.fromParam;
}

/** Whether the kind has any value applied. */
export function isKindApplied(kind: FilterKind, values: FilterValues): boolean {
  return paramsOf(kind).some(param => (values[param] ?? '') !== '');
}

/** Sets one choice (a blank value clears it), then runs the kind's `adjust` hook. */
export function applyChoice(kind: ChoiceFilterKind, values: FilterValues, value: string): FilterValues {
  const next = { ...values, [kind.param]: value };

  return kind.adjust ? kind.adjust(next) : next;
}

/** Clears every parameter a kind owns. */
export function clearKind(kind: FilterKind, values: FilterValues): FilterValues {
  const next: Record<string, string> = { ...values };
  for (const param of paramsOf(kind)) {
    next[param] = '';
  }

  return next;
}

/** Sets a date range, both ends at once. */
export function applyRange(kind: RangeFilterKind, values: FilterValues, from: string, to: string): FilterValues {
  return { ...values, [kind.fromParam]: from, [kind.toParam]: to };
}

/** The address for the given values: the list's own path with each applied parameter, in the kinds' order. */
export function filterHref(action: string, kinds: readonly FilterKind[], values: FilterValues): string {
  const params = new URLSearchParams();
  for (const kind of kinds) {
    for (const param of paramsOf(kind)) {
      const value = (values[param] ?? '').trim();
      if (value !== '') {
        params.set(param, value);
      }
    }
  }
  const query = params.toString();

  return query ? `${action}?${query}` : action;
}

/** The text a chip shows for a range, with the open end written out. */
export function rangeText(from: string, to: string): string {
  if (from !== '' && to !== '') {
    return from === to ? from : `${from} to ${to}`;
  }

  return from !== '' ? `from ${from}` : `to ${to}`;
}

/** One applied filter as a chip: which kind it is, what it shows, and the values with it removed. */
export interface AppliedChip {
  key: string;
  label: string;
  value: string;
  remove: FilterValues;
}

/** The chips for every applied kind, in the kinds' order. A choice chip shows its option's label, not its id. */
export function appliedChips(kinds: readonly FilterKind[], values: FilterValues): AppliedChip[] {
  const chips: AppliedChip[] = [];
  for (const kind of kinds) {
    if (!isKindApplied(kind, values)) {
      continue;
    }
    if (kind.type === 'choice') {
      const selected = kind.options(values).find(option => option.value === values[kind.param]);
      chips.push({
        key: kind.param,
        label: kind.label,
        value: selected?.label ?? values[kind.param] ?? '',
        remove: applyChoice(kind, values, ''),
      });
    } else {
      chips.push({
        key: kind.fromParam,
        label: kind.label,
        value: rangeText(values[kind.fromParam] ?? '', values[kind.toParam] ?? ''),
        remove: clearKind(kind, values),
      });
    }
  }

  return chips;
}
