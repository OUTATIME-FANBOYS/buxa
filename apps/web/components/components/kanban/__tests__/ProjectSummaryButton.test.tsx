// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectSummaryButton } from '../ProjectSummaryButton';

vi.mock('@buxa/middleware/providers/providers', () => ({ useStore: () => ({ readOnly: false }) }));
const h = vi.hoisted(() => ({
  generate: vi.fn(() => Promise.resolve({ kind: 'error', message: 'no' })),
}));
vi.mock('@/actions/kanban', () => ({ generateProjectSummaryAction: h.generate }));

const summaryFixture = {
  generatedAt: '2026-12-15T20:19:00Z',
  generatedLabel: '15 Dec 2026',
  body: {
    producedBy: { name: 'Summary agent' },
    periods: { moved: '9 Dec to 15 Dec 2026', due: '15 Dec to 21 Dec 2026' },
    sections: [
      {
        key: 'moved',
        heading: 'What moved',
        line: '2 tasks moved column in the last 7 days.',
        items: [
          { title: 'Attendance Test', note: 'Moved to To Do on 15 Dec 2026' },
          { title: 'Publish the opening date', note: 'Moved to To Do on 9 Dec 2026' },
        ],
      },
      { key: 'blocked', heading: 'What is blocked', line: 'Nothing is blocked.', items: [] },
      { key: 'due', heading: 'What is due', line: 'Nothing is due in the next 7 days.', items: [] },
    ],
  },
};
const summary = summaryFixture as never;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

function buttonNamed(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find(
    b => b.textContent === name || b.getAttribute('aria-label') === name,
  );
}

describe('ProjectSummaryButton', () => {
  it('is a sparkle button in the header, with no summary text until it is opened', () => {
    act(() => {
      root.render(<ProjectSummaryButton projectId="p1" initial={[summary]} />);
    });

    expect(buttonNamed('Project summary')).toBeDefined();
    expect(document.body.textContent).not.toContain('Attendance Test');
  });

  it('opens the drawer with the title, the period, each section and the writer', () => {
    act(() => {
      root.render(<ProjectSummaryButton projectId="p1" initial={[summary]} />);
    });

    act(() => {
      buttonNamed('Project summary')!.click();
    });

    expect(document.body.textContent).toContain('covers 9 Dec to 15 Dec 2026');
    expect(document.body.textContent).toContain('What moved');
    expect(document.body.textContent).toContain('Attendance Test');
    expect(document.body.textContent).toContain('Moved to To Do on 15 Dec 2026');
    expect(document.body.textContent).toContain('Nothing blocked');
    expect(document.body.textContent).toContain('Nothing due');
    expect(document.body.textContent).toContain('Written by the Summary agent');
  });

  it('writes a new summary each time the sparkle button is pressed', () => {
    h.generate.mockClear();
    act(() => {
      root.render(<ProjectSummaryButton projectId="p1" initial={[summary]} />);
    });

    act(() => {
      buttonNamed('Project summary')!.click();
    });

    expect(h.generate).toHaveBeenCalledTimes(1);
    expect(h.generate).toHaveBeenCalledWith('p1');
  });

  it('closes the drawer with its close button', () => {
    act(() => {
      root.render(<ProjectSummaryButton projectId="p1" initial={[summary]} />);
    });
    act(() => {
      buttonNamed('Project summary')!.click();
    });

    vi.useFakeTimers();
    try {
      act(() => {
        buttonNamed('Close')!.click();
      });
      // The drawer leaves after its exit animation, which the dialog times at 190 ms.
      act(() => {
        vi.advanceTimersByTime(250);
      });
    } finally {
      vi.useRealTimers();
    }

    expect(document.body.textContent).not.toContain('Attendance Test');
  });

  it('disables the footer button while a new summary is being written', () => {
    act(() => {
      root.render(<ProjectSummaryButton projectId="p1" initial={[summary]} />);
    });
    act(() => {
      buttonNamed('Project summary')!.click();
    });

    // Opening the drawer starts a new summary, so the footer button reads "Generating summary…" and is disabled until it ends.
    const footer = [...document.querySelectorAll('button')].find(b => b.textContent === 'Generating summary…');
    expect(footer?.disabled).toBe(true);
  });

  it('lists the computed facts as evidence, each with the tasks behind it', () => {
    const withFacts = {
      ...summaryFixture,
      body: {
        ...summaryFixture.body,
        facts: [
          {
            key: 'overdue',
            label: 'Overdue',
            value: '1 task overdue',
            tasks: [{ title: 'Late task', detail: 'due 10 Dec 2026, in To Do' }],
          },
        ],
      },
    } as never;
    act(() => {
      root.render(<ProjectSummaryButton projectId="p1" initial={[withFacts]} />);
    });
    act(() => {
      buttonNamed('Project summary')!.click();
    });

    expect(document.body.textContent).toContain('Evidence');
    expect(document.body.textContent).toContain('1 task overdue');
    expect(document.body.textContent).toContain('Late task');
    expect(document.body.textContent).toContain('due 10 Dec 2026, in To Do');
  });

  it('shows no evidence for a summary stored before facts existed', () => {
    act(() => {
      root.render(<ProjectSummaryButton projectId="p1" initial={[summary]} />);
    });
    act(() => {
      buttonNamed('Project summary')!.click();
    });

    expect(document.body.textContent).not.toContain('Evidence');
  });

  it('says there is no summary yet when none is stored', () => {
    act(() => {
      root.render(<ProjectSummaryButton projectId="p1" initial={[]} />);
    });
    act(() => {
      buttonNamed('Project summary')!.click();
    });

    expect(document.body.textContent).toContain('No summary yet.');
    expect(document.body.textContent).toContain('Generating summary…');
  });
});
