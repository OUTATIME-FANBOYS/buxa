'use client';

import { useEffect, useRef, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { searchCookie } from '@/config/search';

/** Long enough that a name being typed asks the server once, short enough to feel immediate. */
const PAUSE_MS = 300;

/**
 * A search that needs no button: the list follows the fields as they change. The name (`q`) is stored in a cookie, so it never
 * reaches the address; the other filters do, and stay bookmarkable. The form is a POST so that a submit made before the page
 * is interactive does not put the name in the address either.
 */
export function LiveSearchForm({
  action,
  cookie,
  className,
  children,
}: {
  action: string;
  /** The cookie this search is kept in, from SEARCH_COOKIES. */
  cookie: string;
  className: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancel = () => clearTimeout(timer.current);

  useEffect(() => cancel, []);

  function search(form: HTMLFormElement) {
    const query = new URLSearchParams();
    let name = '';
    for (const [key, value] of new FormData(form)) {
      if (typeof value !== 'string' || value.trim() === '') {
        continue;
      }
      if (key === 'q') {
        name = value;
      } else {
        query.set(key, value);
      }
    }
    document.cookie = searchCookie(cookie, name, window.location.protocol === 'https:');
    // replace, not push: each pause in typing would otherwise add a step to the Back button.
    router.replace(query.size > 0 ? `${action}?${query.toString()}` : action, { scroll: false });
    // The address is often unchanged, so ask the server to read the cookie again.
    router.refresh();
  }

  function searchSoon(form: HTMLFormElement) {
    cancel();
    timer.current = setTimeout(() => search(form), PAUSE_MS);
  }

  return (
    <form
      role="search"
      method="post"
      action={action}
      className={className}
      onChange={(event: FormEvent<HTMLFormElement>) => searchSoon(event.currentTarget)}
      // The field's clear button empties it without a change event.
      onClick={(event: MouseEvent<HTMLFormElement>) => {
        if (event.target instanceof Element && event.target.closest('.search-field__clear')) {
          searchSoon(event.currentTarget);
        }
      }}
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        cancel();
        search(event.currentTarget);
      }}
    >
      {children}
    </form>
  );
}
