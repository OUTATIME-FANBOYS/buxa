import { Icon } from '@/components/atoms';

/** The Ask Buxa mark on a round of neutral glass with a soft glow: the rainbow needs a quiet ground to read. Decorative. */
export function Orb({ large = false }: { large?: boolean }) {
  return (
    <span className={`assistant-orb${large ? ' assistant-orb--large' : ''}`} aria-hidden="true">
      <Icon name="ask-buxa" size={large ? 52 : 20} />
    </span>
  );
}
