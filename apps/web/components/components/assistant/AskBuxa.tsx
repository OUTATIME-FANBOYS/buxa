'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { Button, Icon } from '@/components/atoms';
import { Dialog } from '@/components/components/shared';
import { Conversation } from './Conversation';
import { useConversation } from './conversationStore';
import { offersPanel } from './pageContext';

/** The "Ask Buxa" button in the top bar of the sessions and board pages, and the panel it opens. Chats are saved, and only the person who had one can see it. */
export function AskBuxa({ owner }: { owner: string }) {
  const [open, setOpen] = useState(false);
  const { busy } = useConversation(owner);
  const offered = offersPanel(usePathname() ?? '');

  return (
    <>
      {/* Always present, so the mark in the sidebar moves while an answer is on its way, with or without the button. */}
      {busy && <span hidden data-assistant-busy />}
      {offered && (
        <Button
          type="button"
          variant="glass"
          size="sm"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <Icon name="ask-buxa" size={16} />
          Ask Buxa
        </Button>
      )}
      {open && (
        <Dialog drawer title="Ask Buxa" onClose={() => setOpen(false)} className="assistant-panel">
          {close => (
            <Conversation
              panel
              owner={owner}
              title={<h2>Ask Buxa</h2>}
              actions={<Button type="button" size="sm" iconOnly icon="x" aria-label="Close" onClick={close} />}
            />
          )}
        </Dialog>
      )}
    </>
  );
}
