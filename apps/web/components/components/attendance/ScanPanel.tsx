'use client';

import { useEffect, useRef, useState } from 'react';
import {
  CameraScanner,
  canReadQrWithCamera,
  type CameraScannerHandle,
} from '@/components/components/attendance/scanner';
import { Dialog } from '@/components/components/shared';
import { Button } from '@/components/atoms';

interface Props {
  disabled: boolean;
  onCode: (raw: string) => void;
}

/**
 * The one way to scan a badge: a camera button that opens a "Scan a badge" dialog. The camera starts when the dialog opens and stops
 * when it closes. A successful read sends the code up and closes the dialog. Focus returns to the button when the dialog closes.
 */
export function ScanPanel({ disabled, onCode }: Props) {
  const [open, setOpen] = useState(false);
  // Shown until the page loads, so the server markup matches the first client render; hidden if the browser has no camera API.
  const [cameraSupported, setCameraSupported] = useState(true);
  const toggle = useRef<HTMLButtonElement>(null);
  const scanner = useRef<CameraScannerHandle>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    setCameraSupported(canReadQrWithCamera());
  }, []);

  // When the dialog closes, focus goes back to the button that opened it. The camera starts from the scanner itself (startOnMount).
  useEffect(() => {
    if (!open && wasOpen.current) {
      toggle.current?.focus();
    }
    wasOpen.current = open;
  }, [open]);

  const closeDialog = () => {
    scanner.current?.stop();
    setOpen(false);
  };

  return (
    <div className="scan-panel">
      {cameraSupported ? (
        <Button
          variant="primary"
          ref={toggle}
          type="button"
          size="lg"
          icon="scan"
          className="btn-camera"
          disabled={disabled}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          Scan badges
        </Button>
      ) : (
        <p role="status">This browser cannot use the camera to scan a badge. Find the name on the page instead.</p>
      )}
      {open && (
        <Dialog
          title="Scan a badge"
          onClose={closeDialog}
          className="scan-dialog"
          footer={
            <Button variant="glass" type="button" onClick={closeDialog}>
              Cancel
            </Button>
          }
        >
          <CameraScanner
            ref={scanner}
            startOnMount
            onScan={raw => {
              onCode(raw);
              setOpen(false);
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
