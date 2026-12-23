'use client';

import { useEffect, useRef, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import Form from 'next/form';
import { useRouter } from 'next/navigation';

/** Long enough that a name being typed asks the server once, short enough to feel immediate. */
const PAUSE_MS = 300;

/**
 * A search that needs no button: the address, and so the list, follows the fields as they change. It is still a GET form,
 * so the search stays bookmarkable and Enter submits it.
 */
export function LiveSearchForm({
  action,
  className,
  children,
}: {
  action: string;
  className: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancel = () => clearTimeout(timer.current);

  useEffect(() => cancel, []);

  function searchSoon(form: HTMLFormElement) {
    cancel();
    timer.current = setTimeout(() => {
      const query = new URLSearchParams();
      for (const [key, value] of new FormData(form)) {
        if (typeof value === 'string' && value.trim() !== '') {
          query.set(key, value);
        }
      }
      // replace, not push: each pause in typing would otherwise add a step to the Back button.
      router.replace(query.size > 0 ? `${action}?${query.toString()}` : action, { scroll: false });
    }, PAUSE_MS);
  }

  return (
    <Form
      role="search"
      action={action}
      className={className}
      onChange={(event: FormEvent<HTMLFormElement>) => searchSoon(event.currentTarget)}
      // The field's clear button empties it without a change event.
      onClick={(event: MouseEvent<HTMLFormElement>) => {
        if (event.target instanceof Element && event.target.closest('.search-field__clear')) {
          searchSoon(event.currentTarget);
        }
      }}
      onSubmit={cancel}
    >
      {children}
    </Form>
  );
}
