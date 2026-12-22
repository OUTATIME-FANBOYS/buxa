'use client';

import type { StartScreen as Start } from '@buxa/server/assistant';
import { Icon } from '@/components/atoms';
import { Tag } from '@/components/elements';
import { Orb } from './Orb';

/** The empty chat. Every word with a number in it comes from the server. */
export function StartScreen({
  start,
  firstName,
  onAsk,
}: {
  start: Start;
  firstName: string;
  onAsk: (prompt: string) => void;
}) {
  return (
    <div className="assistant-start">
      <div className="assistant-hero">
        <p className="assistant-greeting">
          <span className="muted">
            {start.greeting}
            {firstName && `, ${firstName}`}.
          </span>
          <strong>What can I help with?</strong>
        </p>
        <div className="assistant-hero-orb">
          {start.bubble && <p className="assistant-bubble">{start.bubble}</p>}
          <Orb large />
        </div>
      </div>
      <div className="assistant-cards">
        {start.cards.map(card => (
          <button type="button" className="assistant-choice" key={card.title} onClick={() => onAsk(card.prompt)}>
            <span className={`assistant-tile assistant-tile--${card.tint}`}>
              <Icon name={card.icon} size={22} />
            </span>
            <strong>{card.title}</strong>
            <span className="muted">{card.body}</span>
            <Tag tone={card.badgeTone}>{card.badge}</Tag>
          </button>
        ))}
      </div>
    </div>
  );
}
