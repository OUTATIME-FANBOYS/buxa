import { AsyncLocalStorage } from 'node:async_hooks';
import type { Repositories } from './repositories';

/*
 * One page load often asks the database the same question several times: the camp's own row, the session list, the classes of a
 * session. Inside withReadScope each of those reads is made once and its answer shared. Nothing is kept between loads, so nothing
 * can go stale or reach another person. Outside a scope every call reads as usual.
 *
 * For reads only: a write inside a scope would not be seen by a read that was already made.
 */
const scope = new AsyncLocalStorage<Map<string, Promise<unknown>>>();

/** Runs `work` as one load. A scope inside a scope joins it. */
export function withReadScope<T>(work: () => Promise<T>): Promise<T> {
  return scope.getStore() ? work() : scope.run(new Map(), work);
}

type Method = (...args: unknown[]) => Promise<unknown>;

/** `repository`, with the named methods answering once per scope for the same arguments. */
function shared<R extends object>(repository: R, name: string, methods: readonly (keyof R & string)[]): R {
  const names = new Set<PropertyKey>(methods);

  return new Proxy(repository, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property);
      if (typeof value !== 'function') {
        return value;
      }
      const method = value.bind(target) as Method;
      if (!names.has(property)) {
        return method;
      }

      return (...args: unknown[]) => {
        const reads = scope.getStore();
        if (!reads) {
          return method(...args);
        }
        const key = `${name}.${String(property)}:${JSON.stringify(args)}`;
        const known = reads.get(key);
        if (known) {
          return known;
        }
        const read = method(...args);
        reads.set(key, read);

        return read;
      };
    },
  });
}

/** The repositories with their most repeated reads shared within a scope. */
export function shareReads(repositories: Repositories): Repositories {
  return {
    ...repositories,
    orgs: shared(repositories.orgs, 'orgs', ['get']),
    classes: shared(repositories.classes, 'classes', ['listSessions', 'getSession', 'listClasses']),
    users: shared(repositories.users, 'users', ['isInstructorIn']),
    people: shared(repositories.people, 'people', ['headcount']),
    attendance: shared(repositories.attendance, 'attendance', ['onSite', 'onSiteCounts']),
  };
}
