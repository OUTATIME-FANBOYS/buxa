'use client';

import { useState } from 'react';
import { Button, Icon } from '@/components/atoms';
import { Dialog } from '@/components/components/shared';
import { Conversation } from './Conversation';

/** The "Ask Buxa" button in the top bar and the panel it opens. Chats are saved, and only the person who had one can see it. */
export function AskBuxa({ owner }: { owner: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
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
      {open && (
        <Dialog drawer title="Ask Buxa" onClose={() => setOpen(false)} className="assistant-panel">
          {close => (
            <Conversation
              owner={owner}
              title={
                <h2 className="assistant-title">
                  <Icon name="ask-buxa" size={20} />
                  Ask Buxa
                </h2>
              }
              actions={<Button type="button" size="sm" iconOnly icon="x" aria-label="Close" onClick={close} />}
            />
          )}
        </Dialog>
      )}
    </>
  );
}
