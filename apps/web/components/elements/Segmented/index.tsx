'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { Button, Icon } from '../../atoms';

interface Thumb {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where the chosen option sits, so one pill can glide to it. Null until it can be measured (on the server, or while the group
 * is hidden); the chosen button then draws its own background.
 */
function useThumb(value: string) {
  const group = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<Thumb | null>(null);

  useLayoutEffect(() => {
    const node = group.current;
    if (!node) {
      return;
    }
    const measure = () => {
      const on = node.querySelector<HTMLElement>('[aria-checked="true"]');
      const next = on?.offsetWidth
        ? { x: on.offsetLeft, y: on.offsetTop, width: on.offsetWidth, height: on.offsetHeight }
        : null;
      setThumb(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);

    return () => observer.disconnect();
  }, [value]);

  return { group, thumb };
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: string }[];
  label: string;
  /** Extra classes for the group, for a screen that sizes it (the settings cards). */
  className?: string;
}) {
  const { group, thumb } = useThumb(value);

  return (
    <div
      ref={group}
      className={`segmented ${className ?? ''}`.trim()}
      role="radiogroup"
      aria-label={label}
      data-glide={thumb ? '' : undefined}
    >
      {thumb && (
        <span
          className="segmented__thumb"
          aria-hidden="true"
          style={{ width: thumb.width, height: thumb.height, transform: `translate(${thumb.x}px, ${thumb.y}px)` }}
        />
      )}
      {options.map(o => (
        <Button
          key={o.value}
          variant="ghost"
          size="sm"
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? 'on' : ''}
          onClick={() => onChange(o.value)}
          title={o.label}
        >
          {o.icon && <Icon name={o.icon} size={15} />}
          <span className={o.icon ? 'seg-label' : ''}>{o.label}</span>
        </Button>
      ))}
    </div>
  );
}
