'use client';

import { useCallback, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { Button, Icon, type ButtonSize, type ButtonVariant } from '@/components/atoms';
import { Popover } from './Popover';

/**
 * An action (`onSelect`) or a link (`href`). A link item navigates; it needs no `onSelect`. An item with `submenu` opens a group
 * of choices under it (Appearance, Timezone); each choice is a radio-style item, `checked` on the current one, and choosing one
 * closes the whole menu.
 */
export interface MenuItem {
  label: string;
  /** A line of muted text under the label, such as what the choice allows. Shown on leaf rows only. */
  description?: string;
  icon?: string;
  onSelect?: () => void;
  href?: string;
  danger?: boolean;
  divider?: boolean;
  disabled?: boolean;
  checked?: boolean;
  submenu?: MenuItem[];
}

const isItem = (x: MenuItem | false | null): x is MenuItem => !!x;

/**
 * The icon in a row, in a fixed 16px slot. Glyphs differ in their own width (a pencil is narrower than a calendar), so without the
 * slot the label would start at a different x in each row.
 */
function MenuIcon({ name }: { name: string }) {
  return (
    <span className="buxa:inline-flex buxa:h-[16px] buxa:w-[16px] buxa:shrink-0 buxa:items-center buxa:justify-center">
      <Icon name={name} size={15} />
    </span>
  );
}

// A menu row. Rows are buttons (or links) that carry the shared button styles, so every override they need is forced (!).
const ROW_BASE =
  'buxa:box-border buxa:flex! buxa:items-center buxa:justify-start! buxa:text-left! buxa:font-normal! buxa:gap-[var(--s3)] buxa:pr-[var(--s3)]! buxa:rounded-[var(--r-1)]! buxa:whitespace-nowrap buxa:w-full! buxa:no-underline buxa:text-[inherit]! buxa:hover:bg-[var(--hover)]! buxa:focus-visible:bg-[var(--hover)]! buxa:focus-visible:outline-none! buxa:disabled:opacity-[0.4]! buxa:disabled:cursor-default!';
// A one-line row: a fixed height, centred.
const ROW = `${ROW_BASE} buxa:h-[34px]! buxa:pointer-coarse:h-[var(--control-touch)]! buxa:pl-[5px]! buxa:py-0!`;
// A row with a description under its label: as tall as its two lines, with room above and below.
const ROW_DESCRIBED = `${ROW_BASE} buxa:h-auto! buxa:min-h-[34px]! buxa:pointer-coarse:min-h-[var(--control-touch)]! buxa:pl-[var(--s3)]! buxa:py-[var(--s2)]!`;
// A choice in a flyout: a radio-style row, as wide as the flyout and left aligned.
export const CHOICE =
  'buxa:box-border buxa:flex! buxa:items-center buxa:font-normal! buxa:gap-[var(--s3)] buxa:h-[32px]! buxa:pointer-coarse:h-[var(--control-touch)]! buxa:px-[var(--s3)]! buxa:py-0! buxa:border-0! buxa:rounded-[var(--r-1)]! buxa:bg-transparent! buxa:[font:inherit]! buxa:text-[inherit]! buxa:whitespace-nowrap buxa:w-full! buxa:justify-start! buxa:text-left! buxa:cursor-pointer buxa:hover:bg-[var(--hover)]! buxa:focus-visible:bg-[var(--hover)]! buxa:focus-visible:outline-none!';
export const CHECK = 'buxa:ml-auto buxa:text-[var(--accent)]';

/** A menu item that opens a group of choices beneath it. */
/**
 * A menu item that opens its choices in a flyout beside it. The flyout opens on hover (and on click, for touch and keyboard), and
 * stays open while the pointer is on either the item or the flyout.
 */
function SubMenu({ item, onChosen }: { item: MenuItem & { submenu: MenuItem[] }; onChosen: () => void }) {
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panel = useId();
  const stay = () => {
    if (timer.current) {
      clearTimeout(timer.current);
    }
  };
  const later = () => {
    stay();
    timer.current = setTimeout(() => setOpen(false), 150);
  };

  return (
    <div ref={row} className="menu-sub-row" onMouseEnter={() => (stay(), setOpen(true))} onMouseLeave={later}>
      <Button
        variant="ghost"
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={panel}
        className={`menu-sub-trigger ${ROW}`}
        onClick={() => setOpen(o => !o)}
      >
        {item.icon && <MenuIcon name={item.icon} />}
        <span>{item.label}</span>
        <Icon
          name="right"
          size={14}
          className={`menu-chev buxa:ml-auto buxa:text-[var(--muted)] ${open ? 'is-open' : ''}`}
        />
      </Button>
      {open && row.current && (
        <Popover
          anchor={row.current}
          onClose={() => setOpen(false)}
          side="beside"
          label={item.label}
          className="menu menu-flyout buxa:w-max buxa:min-w-0!"
        >
          <div
            id={panel}
            role="group"
            aria-label={item.label}
            data-menu-flyout
            className="menu-sub buxa:grid buxa:pl-0 buxa:justify-items-stretch buxa:text-left"
            onMouseEnter={stay}
            onMouseLeave={later}
          >
            {item.submenu.map((choice, j) => (
              <Button
                key={j}
                variant="ghost"
                type="button"
                role="menuitemradio"
                aria-checked={!!choice.checked}
                className={`menu-sub-item ${CHOICE}`}
                onClick={() => {
                  onChosen();
                  choice.onSelect?.();
                }}
              >
                <span className="buxa:flex-[1_1_auto] buxa:text-left">{choice.label}</span>
                {choice.checked && <Icon name="check" size={14} className={`menu-check ${CHECK}`} />}
              </Button>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

export function Menu({
  label,
  trigger,
  items,
  align = 'end',
  className,
  header,
  search,
  footer = [],
  triggerVariant = 'secondary',
  triggerSize = 'md',
  iconOnly = true,
}: {
  label: string;
  trigger: ReactNode;
  /** The trigger is a round icon button by default. Set false for a text trigger, such as "Roster" with its chevron. */
  iconOnly?: boolean;
  /** The trigger's button style: a table row's ⋯ uses the glass variant to match the buttons beside it. */
  triggerVariant?: ButtonVariant;
  triggerSize?: ButtonSize;
  items: (MenuItem | false | null)[];
  align?: 'start' | 'end';
  /** Extra classes for the round trigger button. */
  className?: string;
  /** A line of text above the items. It is not a menu item and cannot be chosen. */
  header?: string;
  /**
   * A search field above the items. The caller filters `items` by `value`. With a search, `items` scroll inside a capped
   * height while the search field and `footer` stay put. Its value is cleared when the menu closes.
   */
  search?: { label: string; placeholder: string; value: string; onChange: (value: string) => void };
  /** Rows that stay fixed under the scrolling `items`, such as "New camp…". Only shown beside the scrolling list (`search`). */
  footer?: (MenuItem | false | null)[];
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLElement>(null);
  const shut = () => {
    setOpen(false);
    search?.onChange('');
  };
  const close = useCallback(() => {
    setOpen(false);
    search?.onChange('');
  }, [search]);
  const list = items.filter(isItem);
  const fixed = footer.filter(isItem);
  const onKey = (e: KeyboardEvent) => {
    const els = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>(
        '[role=menuitem]:not([disabled]), [role=menuitemradio]:not([disabled])',
      ),
    );
    const i = els.findIndex(el => el === document.activeElement);
    const inField = e.target instanceof HTMLInputElement;
    if (inField && e.key === 'Enter') {
      // Enter in the search field moves into the list; a second Enter chooses the item, as usual.
      e.preventDefault();
      els[0]?.focus();
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      els[(i + 1) % els.length]?.focus();
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      els[i < 0 ? els.length - 1 : (i - 1 + els.length) % els.length]?.focus();
    }
    if (!inField && e.key === 'Home') {
      e.preventDefault();
      els[0]?.focus();
    }
    if (!inField && e.key === 'End') {
      e.preventDefault();
      els[els.length - 1]?.focus();
    }
  };

  // One row: a divider, a nested group, a link, or a button, with optional icon buttons on its right.
  const renderRow = (it: MenuItem, i: number) => {
    if (it.divider) {
      return <hr key={i} className="buxa:[margin:var(--s1)_0] buxa:border-0 buxa:border-t buxa:border-[var(--line)]" />;
    }
    if (it.submenu) {
      return (
        <SubMenu
          key={i}
          item={{ ...it, submenu: it.submenu }}
          onChosen={() => {
            close();
            btn.current?.focus();
          }}
        />
      );
    }
    const content = (
      <>
        {it.icon && <MenuIcon name={it.icon} />}
        {it.description ? (
          <span className="buxa:grid buxa:gap-[var(--s1)] buxa:text-left">
            <span>{it.label}</span>
            <span className="buxa:text-[length:var(--fs-xs,12px)] buxa:font-normal buxa:text-[var(--text-3)]">
              {it.description}
            </span>
          </span>
        ) : (
          <span>{it.label}</span>
        )}
        {it.checked && <Icon name="check" size={14} className={`menu-check ${CHECK}`} />}
      </>
    );
    if (it.href) {
      return (
        <Link
          key={i}
          role="menuitem"
          href={it.href}
          className={`${it.danger ? 'danger' : ''} ${it.description ? ROW_DESCRIBED : ROW}`}
          onClick={() => {
            close();
            it.onSelect?.();
          }}
        >
          {content}
        </Link>
      );
    }

    return (
      <Button
        key={i}
        variant="ghost"
        role="menuitem"
        type="button"
        disabled={it.disabled}
        className={`${it.danger ? 'danger buxa:text-[var(--crit)]!' : ''} ${it.description ? ROW_DESCRIBED : ROW}`}
        onClick={() => {
          close();
          btn.current?.focus();
          it.onSelect?.();
        }}
      >
        {content}
      </Button>
    );
  };

  return (
    <>
      {/* onPress stops the press from reaching a card or row the menu sits in, as the old stopPropagation did. */}
      <Button
        ref={btn}
        iconOnly={iconOnly}
        variant={triggerVariant}
        size={triggerSize}
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onPress={() => (open ? shut() : setOpen(true))}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {trigger}
      </Button>
      {open && (
        <Popover anchor={btn.current} onClose={close} align={align} label={label} className="menu">
          <div
            className="buxa:grid"
            role="menu"
            aria-label={label}
            onKeyDown={onKey}
            onClick={e => e.stopPropagation()}
          >
            {search && (
              <div className="buxa:px-[var(--s1)] buxa:pt-[var(--s1)] buxa:pb-[var(--s2)]">
                <input
                  type="search"
                  aria-label={search.label}
                  placeholder={search.placeholder}
                  value={search.value}
                  autoFocus
                  autoComplete="off"
                  onChange={e => search.onChange(e.target.value)}
                  className="buxa:box-border buxa:w-full buxa:h-[28px] buxa:px-[var(--s3)] buxa:rounded-[var(--r-1)] buxa:border buxa:border-[var(--line)] buxa:bg-transparent buxa:text-[var(--text)] buxa:[font:inherit] buxa:placeholder:text-[var(--muted)] buxa:focus-visible:outline-none buxa:focus-visible:border-[var(--accent)]"
                />
              </div>
            )}
            {header && (
              <p
                className="menu-head buxa:py-[var(--s2)] buxa:px-[var(--s3)] buxa:font-semibold buxa:text-[var(--text)] buxa:whitespace-nowrap buxa:overflow-hidden buxa:text-ellipsis buxa:max-w-[240px]"
                role="presentation"
              >
                {header}
              </p>
            )}
            {search ? (
              <div className="buxa:grid buxa:max-h-[min(50vh,360px)] buxa:overflow-y-auto">{list.map(renderRow)}</div>
            ) : (
              list.map(renderRow)
            )}
            {fixed.map((it, i) => renderRow(it, list.length + i))}
          </div>
        </Popover>
      )}
    </>
  );
}
