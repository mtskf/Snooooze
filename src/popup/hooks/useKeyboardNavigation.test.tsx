import React, { useRef, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useKeyboardNavigation } from './useKeyboardNavigation';
import type { Scope } from '../components/ScopeSelector';

interface Row {
  id: string;
  shortcuts: string[];
}

interface HarnessProps {
  rows: Row[];
  initialScope?: Scope;
  initialCalendarOpen?: boolean;
  snoozedItemsShortcut?: string | null;
  settingsShortcut?: string | null;
  handlers: {
    onActivate: (id: string, scope: Scope) => void;
    handleOneMinuteSnooze: (scope: Scope) => void;
  };
}

function Harness({
  rows,
  initialScope = 'selected',
  initialCalendarOpen = false,
  snoozedItemsShortcut = null,
  settingsShortcut = null,
  handlers,
}: HarnessProps) {
  const optionsRef = useRef<HTMLDivElement>(null);
  const [selectedScope, setSelectedScope] = useState<Scope>(initialScope);
  const [isShiftHeld, setShiftHeld] = useState(false);
  const scope: Scope = isShiftHeld ? 'window' : selectedScope;
  const [isCalendarOpen, setIsCalendarOpen] = useState(initialCalendarOpen);

  useKeyboardNavigation({
    rows,
    // Like the popup, activating Pick Date opens the calendar
    onActivate: (id, activeScope) => {
      handlers.onActivate(id, activeScope);
      if (id === 'pick-date') setIsCalendarOpen(true);
    },
    optionsRef,
    setShiftHeld,
    selectScope: setSelectedScope,
    scope,
    handleOneMinuteSnooze: handlers.handleOneMinuteSnooze,
    isCalendarOpen,
    snoozedItemsShortcut,
    settingsShortcut,
  });

  return (
    <div>
      <div ref={optionsRef}>
        {rows.map((row) => (
          <button key={row.id}>{row.id}</button>
        ))}
      </div>
      <div data-testid="scope">{scope}</div>
      <div data-testid="calendar-open">{String(isCalendarOpen)}</div>
      <input data-testid="input" />
    </div>
  );
}

const baseRows: Row[] = [
  { id: 'later', shortcuts: ['L'] },
  { id: 'tomorrow', shortcuts: ['T'] },
];
const withPickDate: Row[] = [...baseRows, { id: 'pick-date', shortcuts: ['D'] }];

const getHandlers = () => ({
  onActivate: vi.fn(),
  handleOneMinuteSnooze: vi.fn(),
});

beforeEach(() => {
  vi.restoreAllMocks();

  globalThis.chrome = {
    runtime: {
      openOptionsPage: vi.fn(),
      getURL: vi.fn((path: string) => `chrome-extension://test/${path}`),
    },
    tabs: {
      create: vi.fn(),
    },
  } as unknown as typeof chrome;

  vi.spyOn(window, 'close').mockImplementation(() => {});
});

describe('useKeyboardNavigation', () => {
  it('handles arrow navigation and scope changes', () => {
    const handlers = getHandlers();
    render(
      <Harness
        rows={baseRows}
        handlers={handlers}
      />
    );

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByTestId('scope')).toHaveTextContent('window');

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByTestId('scope')).toHaveTextContent('selected');

    const [later, tomorrow] = screen.getAllByRole('button');
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(later).toHaveFocus();

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(tomorrow).toHaveFocus();

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(later).toHaveFocus();

    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(tomorrow).toHaveFocus();
  });

  it('enters the options at the bottom on ArrowUp', () => {
    render(<Harness rows={baseRows} handlers={getHandlers()} />);

    fireEvent.keyDown(window, { key: 'ArrowUp' });

    expect(screen.getByRole('button', { name: 'tomorrow' })).toHaveFocus();
  });

  it('leaves arrow keys to a focused input', () => {
    render(<Harness rows={baseRows} handlers={getHandlers()} />);

    const input = screen.getByTestId('input');
    input.focus();
    fireEvent.keyDown(input, { key: 'ArrowDown' });

    expect(input).toHaveFocus();
  });

  it('activates the row whose key is pressed', () => {
    const handlers = getHandlers();
    render(<Harness rows={withPickDate} handlers={handlers} />);

    fireEvent.keyDown(window, { key: 'd' });
    expect(handlers.onActivate).toHaveBeenCalledWith('pick-date', 'selected');
  });

  it('honors shortcut keys for snoozed items and settings', () => {
    const handlers = getHandlers();
    render(
      <Harness
        rows={baseRows}
        handlers={handlers}
        snoozedItemsShortcut="S"
        settingsShortcut="G"
      />
    );

    fireEvent.keyDown(window, { key: 's' });
    expect(chrome.runtime.openOptionsPage).toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'g' });
    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://test/src/options/index.html#settings',
    });
  });

  it('closes the window on Escape when calendar is closed', () => {
    const handlers = getHandlers();
    render(
      <Harness
        rows={baseRows}
        handlers={handlers}
      />
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(window.close).toHaveBeenCalled();
  });

  it('handles item shortcut and shift scope toggling', () => {
    const handlers = getHandlers();
    render(
      <Harness
        rows={baseRows}
        handlers={handlers}
      />
    );

    fireEvent.keyDown(window, { key: 'Shift' });
    expect(screen.getByTestId('scope')).toHaveTextContent('window');

    fireEvent.keyDown(window, { key: 'l', shiftKey: true });
    expect(handlers.onActivate).toHaveBeenCalledWith('later', 'window');

    fireEvent.keyUp(window, { key: 'Shift' });
    expect(screen.getByTestId('scope')).toHaveTextContent('selected');
  });

  it('returns to the window scope when Shift is released after choosing Window', () => {
    render(<Harness rows={baseRows} handlers={getHandlers()} />);

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'Shift' });
    fireEvent.keyUp(window, { key: 'Shift' });

    expect(screen.getByTestId('scope')).toHaveTextContent('window');
  });

  it('keeps a scope chosen while Shift is held after Shift is released', () => {
    render(<Harness rows={baseRows} initialScope="window" handlers={getHandlers()} />);

    fireEvent.keyDown(window, { key: 'Shift' });
    fireEvent.keyDown(window, { key: 'ArrowLeft', shiftKey: true });
    expect(screen.getByTestId('scope')).toHaveTextContent('window');
    fireEvent.keyUp(window, { key: 'Shift' });

    expect(screen.getByTestId('scope')).toHaveTextContent('selected');
  });

  // Shift+digit yields a layout-dependent symbol (US Shift+9 is "(", JIS Shift+8 is "("),
  // so a digit shortcut must still fire for the window scope.
  it.each([
    ['1', '!', 'Digit1'],
    ['9', '(', 'Digit9'],
    ['8', '(', 'Digit8'],
  ])('snoozes the window on Shift+%s whatever symbol it types (%s)', (digit, symbol, code) => {
    const handlers = getHandlers();
    render(<Harness rows={[{ id: 'digit', shortcuts: [digit] }]} handlers={handlers} />);

    fireEvent.keyDown(window, { key: symbol, code, shiftKey: true });

    expect(handlers.onActivate).toHaveBeenCalledWith('digit', 'window');
  });

  it('still fires a symbol shortcut saved on a digit-row key', () => {
    const handlers = getHandlers();
    render(
      <Harness
        rows={[{ id: 'digit', shortcuts: ['9'] }, { id: 'paren', shortcuts: ['('] }]}
       
        handlers={handlers}
      />
    );

    fireEvent.keyDown(window, { key: '(', code: 'Digit9', shiftKey: true });

    expect(handlers.onActivate).toHaveBeenCalledWith('paren', 'window');
    expect(handlers.onActivate).toHaveBeenCalledTimes(1);
  });

  it.each(['ctrlKey', 'metaKey', 'altKey'] as const)(
    'ignores every shortcut while %s is held',
    (modifier) => {
      const handlers = getHandlers();
      render(
        <Harness
          rows={withPickDate}
          handlers={handlers}
          snoozedItemsShortcut="S"
          settingsShortcut="G"
        />
      );

      for (const key of ['t', 'T', 'd', 's', 'g', 'Enter', 'ArrowDown', 'ArrowRight', 'Escape']) {
        fireEvent.keyDown(window, { key, [modifier]: true });
      }

      expect(handlers.onActivate).not.toHaveBeenCalled();
      expect(screen.getByTestId('calendar-open')).toHaveTextContent('false');
      expect(document.body).toHaveFocus();
      expect(screen.getByTestId('scope')).toHaveTextContent('selected');
      expect(chrome.runtime.openOptionsPage).not.toHaveBeenCalled();
      expect(chrome.tabs.create).not.toHaveBeenCalled();
      expect(window.close).not.toHaveBeenCalled();
    }
  );

  // The Harness props are all stable here, so nothing but the calendar state changes.
  it('ignores shortcuts once the calendar has been opened', () => {
    const handlers = getHandlers();
    render(<Harness rows={withPickDate} handlers={handlers} />);

    fireEvent.keyDown(window, { key: 'd' });
    fireEvent.keyDown(window, { key: 'l' });

    expect(handlers.onActivate).toHaveBeenCalledTimes(1);
    expect(handlers.onActivate).toHaveBeenCalledWith('pick-date', 'selected');
  });

  it('reads the latest props without re-attaching its listeners', () => {
    const handlers = getHandlers();
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { rerender, unmount } = render(<Harness rows={baseRows} handlers={handlers} />);
    const keyCalls = (spy: typeof add | typeof remove) =>
      spy.mock.calls.filter(([type]) => type === 'keydown' || type === 'keyup').length;

    rerender(<Harness rows={[{ id: 'weekend', shortcuts: ['W'] }]} handlers={handlers} />);
    fireEvent.keyDown(window, { key: 'w' });

    expect(handlers.onActivate).toHaveBeenCalledWith('weekend', 'selected');
    expect(keyCalls(add)).toBe(2);
    expect(keyCalls(remove)).toBe(0);

    unmount();
    fireEvent.keyDown(window, { key: 'w' });

    expect(keyCalls(remove)).toBe(2);
    expect(handlers.onActivate).toHaveBeenCalledTimes(1);
  });

  it('triggers hidden jjj command and ignores input when calendar is open', () => {
    const handlers = getHandlers();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));

    const { unmount } = render(
      <Harness
        rows={baseRows}
        handlers={handlers}
        initialScope="window"
      />
    );

    fireEvent.keyDown(window, { key: 'j' });
    vi.advanceTimersByTime(100);
    fireEvent.keyDown(window, { key: 'j' });
    vi.advanceTimersByTime(100);
    fireEvent.keyDown(window, { key: 'j' });

    expect(handlers.handleOneMinuteSnooze).toHaveBeenCalledWith('window');

    unmount();
    render(
      <Harness
        rows={baseRows}
        handlers={handlers}
        initialCalendarOpen={true}
      />
    );

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(document.body).toHaveFocus();

    vi.useRealTimers();
  });
});
