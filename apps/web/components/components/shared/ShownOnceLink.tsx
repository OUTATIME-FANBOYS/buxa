'use client';

import { useState } from 'react';
import { Field } from '@/components/elements';
import { Button } from '@/components/atoms';

/** A one-time link, shown once with a Copy button. The page never stores it. */
export function ShownOnceLink({ label, note, link }: { label: string; note: string; link: string }) {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(link);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="buxa:grid buxa:basis-full buxa:gap-2 buxa:text-center" role="status">
      <p className="buxa:m-0 buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-2)]">{note}</p>
      <Field label={label}>
        <input
          readOnly
          value={link}
          onFocus={event => event.currentTarget.select()}
          className="buxa:box-border buxa:h-[var(--control-h)] buxa:w-full buxa:min-w-0 buxa:rounded-[var(--r-1)] buxa:border buxa:border-[var(--line)] buxa:bg-[var(--surface)] buxa:px-3 buxa:font-[inherit] buxa:text-[var(--text)]"
        />
      </Field>
      <div className="buxa:flex buxa:justify-center">
        <Button type="button" variant="glass" icon="copy" onClick={() => void copy()}>
          {copied === link ? 'Copied' : 'Copy link'}
        </Button>
      </div>
    </div>
  );
}
