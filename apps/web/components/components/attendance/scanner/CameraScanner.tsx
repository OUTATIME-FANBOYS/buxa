'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { createScanDeduper } from '@buxa/shared';
import { Button } from '@/components/atoms';

/**
 * Reads a QR code with the phone camera and calls `onScan` once per distinct code. The camera never starts on its own:
 * the parent calls `start` from a tap handler, so the browser treats it as a user gesture. A scan stops the camera.
 */
interface CameraScannerProps {
  onScan: (raw: string) => void;
  /** Start the camera as soon as the scanner mounts (a dialog that opens the camera). */
  startOnMount?: boolean;
}

/** What the parent can ask the scanner to do. `stop` also cancels a camera that is still starting. */
export interface CameraScannerHandle {
  start: () => void;
  stop: () => void;
}

interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
interface DetectorCtor {
  new (options: { formats: string[] }): Detector;
}
type Phase = 'idle' | 'starting' | 'scanning' | 'denied' | 'failed';

const detectorCtor = (): DetectorCtor | null => {
  const ctor: unknown = Reflect.get(globalThis, 'BarcodeDetector');

  return typeof ctor === 'function' ? (ctor as DetectorCtor) : null;
};

/**
 * True when this browser has a camera API. Checked after the page has loaded, never during render. Reading the code does not depend
 * on the browser: a browser with the built-in BarcodeDetector uses it, and every other browser (Safari, Firefox) reads the frame with
 * jsQR, so a badge scans on a laptop too.
 */
export function canReadQrWithCamera(): boolean {
  return !!navigator.mediaDevices?.getUserMedia;
}

export const CameraScanner = forwardRef<CameraScannerHandle, CameraScannerProps>(function CameraScanner(
  { onScan, startOnMount = false },
  handle,
) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  // Each start gets a number. A stop moves the number on, so a camera that finishes starting after a stop is switched off.
  const attempt = useRef(0);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const [phase, setPhase] = useState<Phase>('idle');

  const stop = useCallback(() => {
    attempt.current += 1;
    stream.current?.getTracks().forEach(t => t.stop());
    stream.current = null;
    setPhase('idle');
  }, []);

  const start = useCallback(() => {
    attempt.current += 1;
    const mine = attempt.current;
    setPhase('starting');
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }).then(
      found => {
        if (mine !== attempt.current) {
          found.getTracks().forEach(t => t.stop());

          return;
        }
        stream.current = found;
        setPhase('scanning');
      },
      (err: unknown) => {
        if (mine !== attempt.current) {
          return;
        }
        const name = err instanceof DOMException ? err.name : '';
        setPhase(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'failed');
      },
    );
  }, []);

  useImperativeHandle(handle, () => ({ start, stop }), [start, stop]);
  // Leaving the page (the panel unmounts) switches the camera off. A dialog that opens the camera starts it here, once it has mounted.
  useEffect(() => {
    if (startOnMount) {
      start();
    }

    return stop;
  }, [start, stop, startOnMount]);

  useEffect(() => {
    if (phase !== 'scanning') {
      return;
    }
    const Ctor = detectorCtor();
    const el = video.current;
    if (!el || !stream.current) {
      return;
    }
    const detector = Ctor ? new Ctor({ formats: ['qr_code'] }) : null;
    const frame = document.createElement('canvas');
    const context = frame.getContext('2d', { willReadFrequently: true });
    /** The code in the current frame, or null. Built-in detector where it exists; jsQR on the frame everywhere else. */
    const readFrame = async (): Promise<string | null> => {
      if (detector) {
        const found = await detector.detect(el);

        return found[0]?.rawValue ?? null;
      }
      if (!context || el.videoWidth === 0) {
        return null;
      }
      frame.width = el.videoWidth;
      frame.height = el.videoHeight;
      context.drawImage(el, 0, 0, frame.width, frame.height);
      const pixels = context.getImageData(0, 0, frame.width, frame.height);

      return jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
    };
    const dedupe = createScanDeduper(Infinity);
    let live = true;
    el.srcObject = stream.current;
    void el.play().catch(() => undefined);
    const tick = async () => {
      while (live) {
        try {
          const code = await readFrame();
          if (code && dedupe.accept(code)) {
            live = false;
            stop();
            onScanRef.current(code);

            return;
          }
        } catch {
          /* a frame that cannot be read is skipped */
        }
        await new Promise(r => setTimeout(r, 250));
      }
    };
    void tick();

    return () => {
      live = false;
    };
  }, [phase, stop]);

  return (
    <div className="camera-scanner">
      {(phase === 'starting' || phase === 'scanning') && (
        // A fixed 4:3 frame: the video fills it with object-fit: cover, and the square guide shows where to hold the badge.
        <div className="camera-frame">
          {phase === 'scanning' && (
            <video
              ref={video}
              className="camera-video"
              playsInline
              muted
              aria-label="Camera view for scanning a badge"
            />
          )}
          <div className="camera-guide" aria-hidden="true" />
        </div>
      )}
      {(phase === 'denied' || phase === 'failed') && (
        <>
          <p className="notice tone-crit" role="alert">
            <strong>{phase === 'denied' ? 'Camera access is blocked.' : 'The camera could not start.'}</strong>
            <span>
              {phase === 'denied'
                ? 'Allow the camera for this site, then try again. On an iPhone: Settings, Safari, Camera, and choose Allow. On Android Chrome: tap the lock icon in the address bar, then Permissions, then Camera, and choose Allow. Or cancel and find the name on the page.'
                : 'Try again. If another app is using the camera, close it first. Or cancel and find the name on the page.'}
            </span>
          </p>
          <Button variant="primary" type="button" onClick={start}>
            Try again
          </Button>
        </>
      )}
      <p className="camera-status" role="status" aria-live="polite">
        {phase === 'starting' && 'Starting the camera...'}
        {phase === 'scanning' && 'Hold the badge in the frame.'}
      </p>
    </div>
  );
});
