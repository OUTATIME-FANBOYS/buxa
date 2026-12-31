// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScanPanel } from '@/components/components/attendance';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
let getUserMedia: ReturnType<typeof vi.fn>;
let frames: { rawValue: string }[] = [];
let trackStop: ReturnType<typeof vi.fn>;
let onCode: ReturnType<typeof vi.fn<(raw: string) => void>>;

// The dialog is portalled to document.body, so the page buttons are in the host and the dialog's are not.
const pageButtonByText = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text);
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const dialogButtonByText = (text: string) =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find(b => b.textContent === text);
const flush = () =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });

function render() {
  act(() => {
    root.render(<ScanPanel disabled={false} onCode={onCode} />);
  });
}

function openDialog() {
  act(() => pageButtonByText('Scan badges')?.click());
}

function stubCameraBrowser() {
  vi.stubGlobal(
    'BarcodeDetector',
    class {
      detect(): Promise<{ rawValue: string }[]> {
        return Promise.resolve(frames);
      }
    },
  );
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  frames = [];
  trackStop = vi.fn();
  getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop: trackStop }] });
  onCode = vi.fn<(raw: string) => void>();
  stubCameraBrowser();
  HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'mediaDevices');
});

describe('ScanPanel camera dialog', () => {
  it('the camera button opens a dialog titled Scan a badge, not an inline panel', () => {
    render();
    expect(dialog()).toBeNull();
    openDialog();
    expect(dialog()?.getAttribute('aria-label')).toBe('Scan a badge');
    expect(host.querySelector('#camera-scanner')).toBeNull();
    expect(host.querySelector('.camera-slot')).toBeNull();
  });

  it('opening the dialog starts the camera once', () => {
    render();
    openDialog();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('the dialog holds a 4:3 frame with a square guide and one status line', async () => {
    render();
    openDialog();
    expect(dialog()?.querySelector('.camera-frame')).not.toBeNull();
    expect(dialog()?.querySelector('.camera-guide')).not.toBeNull();
    expect(dialog()?.querySelector('.camera-status')?.textContent).toContain('Starting the camera...');
    await flush();
    expect(dialog()?.querySelector('.camera-status')?.textContent).toBe('Hold the badge in the frame.');
  });

  it('the dialog has a Cancel button and no Close camera control anywhere', () => {
    render();
    openDialog();
    expect(dialogButtonByText('Cancel')).toBeDefined();
    expect(host.textContent).not.toContain('Close camera');
    expect(document.body.textContent).not.toContain('Close camera');
  });

  it('Cancel closes the dialog, stops the camera and returns focus to the button', async () => {
    render();
    openDialog();
    await flush();
    act(() => dialogButtonByText('Cancel')?.click());
    expect(dialog()).toBeNull();
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(pageButtonByText('Scan badges'));
  });

  it('a blocked camera shows its message and Try again inside the dialog, and Try again asks again', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('blocked', 'NotAllowedError'));
    render();
    openDialog();
    await flush();
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain('Camera access is blocked.');
    expect(dialog()?.textContent).toContain('find the name on the page');
    act(() => dialogButtonByText('Try again')?.click());
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it('the camera button stays on the page while the dialog is open', () => {
    render();
    openDialog();
    expect(host.querySelector('.camera-frame')).toBeNull();
    expect(pageButtonByText('Scan badges')).toBeDefined();
  });

  it('a browser with no camera API hides the camera button and shows the message on the page', async () => {
    Reflect.deleteProperty(navigator, 'mediaDevices');
    render();
    await flush();
    expect(pageButtonByText('Scan badges')).toBeUndefined();
    expect(host.textContent).toContain('This browser cannot use the camera to scan a badge.');
    expect(host.querySelector('input')).toBeNull();
  });

  it('a browser without the built-in QR reader still offers the camera (jsQR reads the frame)', async () => {
    Reflect.deleteProperty(globalThis, 'BarcodeDetector');
    render();
    await flush();
    expect(pageButtonByText('Scan badges')).toBeDefined();
  });

  it('a successful scan sends the code up and closes the dialog', async () => {
    frames = [{ rawValue: 'bx1.abc' }];
    render();
    openDialog();
    await flush();
    expect(onCode).toHaveBeenCalledWith('bx1.abc');
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
    expect(pageButtonByText('Scan badges')).toBeDefined();
  });
});
