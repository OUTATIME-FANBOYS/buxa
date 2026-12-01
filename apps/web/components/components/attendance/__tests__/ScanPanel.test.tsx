import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ScanPanel } from '@/components/components/attendance';

describe('ScanPanel', () => {
  it('renders the camera button and no scan field', () => {
    const html = renderToStaticMarkup(<ScanPanel disabled={false} onCode={() => undefined} />);
    expect(html).toContain('class="scan-panel"');
    expect(html).toContain('Scan with camera');
    expect(html).not.toContain('id="scan-code"');
    expect(html).not.toContain('type a code');
  });

  it('keeps the camera in a dialog: no inline camera panel and no Close camera control on the page', () => {
    const html = renderToStaticMarkup(<ScanPanel disabled={false} onCode={() => undefined} />);
    expect(html).not.toContain('id="camera-scanner"');
    expect(html).not.toContain('camera-slot');
    expect(html).not.toContain('Close camera');
    expect(html).not.toContain('Scan a badge');
  });
});
