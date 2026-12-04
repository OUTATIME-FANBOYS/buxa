'use client';

import { useId, useState } from 'react';
import { DatePicker, TextField } from '@/components/atoms';
import { Segmented } from '@/components/elements';

/*
 * The Price section of a session form (issue #459). It is for information only: families see the price and any discount before they
 * register, and nothing is charged here. A discount is optional. Its type starts unselected, so a form with no discount posts none;
 * the server refuses a discount that is only partly filled in, and says which part is missing.
 */

export type DiscountChoice = 'percentage' | 'amount';

export interface SessionPriceDefaults {
  priceAmount?: string;
  currency?: string;
  discountType?: DiscountChoice | null;
  /** The value as typed: a whole percentage, or an amount in the price's currency. */
  discountValue?: string;
  discountUntil?: string | null;
}

export function SessionPriceFields({
  error,
  defaults = {},
}: {
  /** The server's message for a field, or undefined when it has none. */
  error: (name: string) => string | null | undefined;
  defaults?: SessionPriceDefaults;
}) {
  const [discountType, setDiscountType] = useState<DiscountChoice | null>(defaults.discountType ?? null);
  const headingId = useId();

  return (
    <div role="group" aria-labelledby={headingId} className="session-price buxa:grid buxa:gap-[var(--s3)]">
      <span
        id={headingId}
        className="field-label buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--text-2)]"
      >
        Price
      </span>
      <p className="class-helper">For information only. Nothing is charged.</p>
      <div className="buxa:grid buxa:grid-cols-2 buxa:gap-[var(--s3)] buxa:items-end">
        <TextField
          label="Price"
          name="priceAmount"
          placeholder="45.00"
          error={error('priceAmount')}
          errorRole="status"
          maxLength={20}
          autoComplete="off"
          defaultValue={defaults.priceAmount}
        />
        <TextField
          label="Currency"
          name="priceCurrency"
          maxLength={3}
          autoComplete="off"
          error={error('priceCurrency')}
          errorRole="status"
          defaultValue={defaults.currency ?? 'USD'}
        />
      </div>
      {/* The three discount fields share one row, each a third of its width. */}
      <div className="buxa:grid buxa:grid-cols-3 buxa:gap-[var(--s3)] buxa:items-end">
        <div className="buxa:grid buxa:gap-[var(--s2)]">
          <span className="field-label buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--text-2)]">
            Discount
          </span>
          <Segmented<DiscountChoice>
            label="Discount type"
            value={discountType ?? ('' as DiscountChoice)}
            onChange={setDiscountType}
            options={[
              { value: 'percentage', label: 'Percentage' },
              { value: 'amount', label: 'Amount' },
            ]}
          />
          {/* The chosen type travels with the form. Blank (no discount) posts an empty value, which the server reads as none. */}
          <input type="hidden" name="discountType" value={discountType ?? ''} />
          {error('discountType') && (
            <p className="class-helper" role="status">
              {error('discountType')}
            </p>
          )}
        </div>
        <TextField
          label="Discount value"
          name="discountValue"
          placeholder="10"
          error={error('discountValue')}
          errorRole="status"
          maxLength={20}
          autoComplete="off"
          defaultValue={defaults.discountValue}
        />
        <DatePicker
          label="Discount applies until"
          name="discountUntil"
          defaultValue={defaults.discountUntil ?? null}
          error={error('discountUntil')}
        />
      </div>
      <p className="class-helper">
        The discounted price applies until and including this day, in the camp&apos;s time zone.
      </p>
    </div>
  );
}
