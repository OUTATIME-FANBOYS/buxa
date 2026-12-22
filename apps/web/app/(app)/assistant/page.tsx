import { Icon } from '@/components/atoms';
import type { Metadata } from 'next';
import { Conversation } from '@/components/components/assistant';
import { getCurrentCamp, requireSession } from '@buxa/server/shared/session/index';

export const metadata: Metadata = { title: 'Ask Buxa' };

/** The full-page chat. It shows the same conversation as the side panel; the server checks every request it makes. */
export default async function AskBuxaPage() {
  const session = await requireSession();
  const camp = await getCurrentCamp(session);

  return camp ? (
    <section className="assistant-page">
      <Conversation
        owner={`${session.user.id}:${camp.orgId}`}
        title={
          <h1 className="assistant-title">
            <Icon name="ask-buxa" size={20} />
            Ask Buxa
          </h1>
        }
      />
    </section>
  ) : null;
}
