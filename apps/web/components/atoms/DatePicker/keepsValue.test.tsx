// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DatePicker } from './index';
import { DateTimeField } from '../DateTimeField';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('a typed date survives a form reset (what a failed save does)', () => {
  let root: Root;
  let host: HTMLDivElement;
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const mount = (ui: React.ReactElement) => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    act(() => root.render(<form>{ui}</form>));
  };
  const type = (input: HTMLInputElement, value: string) =>
    act(() => {
      // React listens for the native input event; set through the prototype setter so it sees the change.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

  it('keeps a DatePicker value, and starts empty with no default', () => {
    mount(<DatePicker label="Start" name="startsOn" />);
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.value).toBe('');
    type(input, '2027-01-04');
    act(() => host.querySelector('form')!.reset());
    expect(host.querySelector<HTMLInputElement>('input')!.value).toBe('2027-01-04');
  });

  it('keeps a DateTimeField value and marks the allowed range on the input', () => {
    mount(<DateTimeField label="Starts" name="startsAt" minValue="2027-01-04T00:00" maxValue="2027-02-27T23:59" />);
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.min).toBe('2027-01-04T00:00');
    expect(input.max).toBe('2027-02-27T23:59');
    expect(input.value).toBe('');
    type(input, '2027-01-05T10:25');
    act(() => host.querySelector('form')!.reset());
    expect(host.querySelector<HTMLInputElement>('input')!.value).toBe('2027-01-05T10:25');
  });
});
