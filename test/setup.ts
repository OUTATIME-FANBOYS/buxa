import { vi } from 'vitest';

/*
 * Test setup, run before every test file.
 *
 * `cookies()` from next/headers only works inside a request. The server reads the session and the viewer's time zone through it, so
 * a test that renders a server component without a request gets an empty cookie jar here. A test that needs real cookies mocks
 * next/headers itself, and its mock wins.
 */
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({ get: () => undefined, has: () => false, set: () => undefined, delete: () => undefined }),
}));

/*
 * jsdom has no canvas. The camera scanner reads frames through a canvas when the browser has no built-in QR reader; with none here,
 * a frame simply reads as nothing, which is what a camera with no code in view does.
 */
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
}

/* Registration answers and documents are encrypted before they are stored. A fixed test key, never a real one. */
process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 5).toString('base64');
