import { isHttpError } from '../../shared/http/errors';

/** What a page can show: the data, or the reason it cannot be shown. Anything else goes to the error boundary. */
export type Loaded<T> = { ok: true; value: T } | { ok: false; reason: 'forbidden' | 'not-found' };

/** True for a 404 from the services, the usual "this record does not exist" answer. */
const isHttpNotFound = (error: unknown): boolean => isHttpError(error) && error.statusCode === 404;

/**
 * Runs a read and turns a 403 or "not found" into a result a page can show. Anything else goes to the error boundary.
 * `isNotFound` says which error means "not found"; the default is a 404 from the services.
 */
export async function guarded<T>(
  work: () => Promise<T>,
  isNotFound: (error: unknown) => boolean = isHttpNotFound,
): Promise<Loaded<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (isHttpError(error) && error.statusCode === 403) {
      return { ok: false, reason: 'forbidden' };
    }
    if (isNotFound(error)) {
      return { ok: false, reason: 'not-found' };
    }
    throw error;
  }
}
