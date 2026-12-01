// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NewCampForm } from '../NewCampForm';

const camp = vi.hoisted(() => ({
  createCampAction: vi.fn(() => Promise.resolve({ status: 'idle' })),
}));
vi.mock('@/actions/camp', () => ({ createCampAction: camp.createCampAction }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The zone the browser reports, as a test sets it. */
function browserZone(zone: string) {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
    timeZone: zone,
  } as Intl.ResolvedDateTimeFormatOptions);
}

describe('NewCampForm time zone', () => {
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  const render = () => act(() => root.render(<NewCampForm first />));
  const zoneField = () => document.querySelector<HTMLInputElement>('input[name="timezone"]');
  const form = () => document.querySelector<HTMLFormElement>('form');
  const submitButton = () => document.querySelector<HTMLButtonElement>('form button');

  it('sends the browser time zone in the hidden field, and says which zone the camp will use', () => {
    browserZone('America/Los_Angeles');
    render();
    expect(zoneField()?.value).toBe('America/Los_Angeles');
    expect(document.body.textContent).toContain('Camp time zone: America/Los_Angeles.');
    expect(submitButton()?.disabled).toBe(false);
  });

  it('does not submit without a zone: the browser gave none, so the form says so and the submit is stopped', () => {
    browserZone('');
    render();
    expect(zoneField()?.value).toBe('');
    expect(document.body.textContent).toContain('This browser did not give a time zone');
    expect(submitButton()?.disabled).toBe(true);

    act(() => {
      form()?.requestSubmit();
    });
    expect(camp.createCampAction).not.toHaveBeenCalled();
  });

  it('refuses a zone the camp cannot use, so the form stays closed for it too', () => {
    browserZone('Mars/Base');
    render();
    expect(zoneField()?.value).toBe('');
    expect(submitButton()?.disabled).toBe(true);
  });
});
