import { Icon } from '@/components/atoms';

/** The Ask Buxa mark beside the name and the greeting. Large enough in the greeting to show its busy layers. Decorative. */
export function Orb({ large = false }: { large?: boolean }) {
  return (
    <span className="assistant-orb" aria-hidden="true">
      <Icon name="ask-buxa" size={large ? 40 : 20} />
    </span>
  );
}
