'use client';

import { useState } from 'react';
import { Icon } from '@/components/atoms';
import { Menu } from '@/components/components';

/**
 * A choose-one filter in the board's filter style: a chip showing the choice, opening a menu. The first option is the one that
 * filters nothing, so the chip is highlighted on any other. `searchable` adds a search field and a scrolling list.
 */
export function FilterMenu<T extends string>({
  label,
  value,
  options,
  searchable = false,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  searchable?: boolean;
  onChange: (value: T) => void;
}) {
  const [text, setText] = useState('');
  const chosen = options.find(option => option.value === value) ?? options[0];
  const needle = text.trim().toLowerCase();

  return (
    <Menu
      label={`${label}: ${chosen?.label ?? ''}`}
      iconOnly={false}
      triggerVariant="ghost"
      triggerSize="sm"
      className={`chip ${chosen === options[0] ? '' : 'on'}`}
      align="start"
      trigger={
        <>
          {chosen?.label}
          <Icon name="down" size={13} />
        </>
      }
      search={
        searchable
          ? { label: `Find a ${label.toLowerCase()}`, placeholder: 'Search', value: text, onChange: setText }
          : undefined
      }
      items={options
        .filter(option => option.label.toLowerCase().includes(needle))
        .map(option => ({
          label: option.label,
          checked: option.value === value,
          onSelect: () => onChange(option.value),
        }))}
    />
  );
}
