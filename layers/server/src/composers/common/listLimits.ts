/** The most items one bulk action takes. A list from the browser can be any size, so each is checked before any work. */
export const MAX_BULK_ITEMS = 1000;
/** The most group rows one set-up creates. */
export const MAX_SET_UP_ROWS = 50;

export const TOO_MANY = `Choose at most ${MAX_BULK_ITEMS} at a time.`;

/** True for a list small enough to work through. Anything that is not a list is refused too. */
export const withinBulkLimit = (value: unknown): boolean => Array.isArray(value) && value.length <= MAX_BULK_ITEMS;
