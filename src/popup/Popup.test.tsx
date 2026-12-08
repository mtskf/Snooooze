import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Popup from './Popup';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fromZonedTime } from 'date-fns-tz';
import { OTHER_TZ } from '../test/timezones';
import { wallTimeToInstant } from '../utils/timeUtils';
import { formatRestoreTime, formatTime } from '../utils/formatUtils';

declare const global: typeof globalThis & { chrome: typeof chrome };

// Mock dependencies
vi.mock('../background/snoozeLogic', () => ({
  snooze: vi.fn(),
  popCheck: vi.fn(),
  initStorage: vi.fn(),
}));

// settingMinutes stays real: the Popup's start-day/end-day times depend on its fallbacks.
// computeTime gives each option its own fake instant (see beforeEach), so a test can tell which
// option snoozed; the "with the real computeTime" tests restore the real one.
vi.mock('../utils/timeUtils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/timeUtils')>()),
  computeTime: vi.fn(),
}));

// The mock records `disabled` and picks `calendarPick`, so tests can check both
// which days are offered and what happens when a day is chosen.
const calendarState = vi.hoisted(() => ({
  pick: null as Date | null,
  disabled: undefined as ((day: Date) => boolean) | undefined,
  defaultMonth: undefined as Date | undefined,
  today: undefined as Date | undefined,
}));
vi.mock('@/components/ui/calendar', () => ({
  Calendar: ({ onSelect, disabled, defaultMonth, today }: {
    onSelect: (date: Date) => void;
    disabled?: (day: Date) => boolean;
    defaultMonth?: Date;
    today?: Date;
  }) => {
    calendarState.disabled = disabled;
    calendarState.defaultMonth = defaultMonth;
    calendarState.today = today;
    return (
      <button type="button" onClick={() => onSelect(calendarState.pick ?? new Date(2024, 1, 1))}>
        Mock Calendar
      </button>
    );
  },
}));

import { snooze } from '../background/snoozeLogic';
import { computeTime } from '../utils/timeUtils';

// Future instants: a click whose time has already passed redraws instead of snoozing
const FAKE_TIMES: Record<string, number> = {
  'later-today': Date.UTC(2099, 0, 1, 10),
  'this-evening': Date.UTC(2099, 0, 1, 17),
  tomorrow: Date.UTC(2099, 0, 2, 8),
  'this-weekend': Date.UTC(2099, 0, 6, 8),
  'next-monday': Date.UTC(2099, 0, 8, 8),
  'in-a-week': Date.UTC(2099, 0, 9, 8),
  'in-a-month': Date.UTC(2099, 1, 2, 8),
};

const snoozeMessages = () =>
  vi.mocked(global.chrome.runtime.sendMessage).mock.calls
    .map(([msg]) => msg as unknown as { action?: string; popTime?: number })
    .filter((msg) => msg.action === 'snooze');
// Row text for an instant, in the environment's locale like the Popup (formatUtils.test pins the format)
const shown = (t: number, timezone = 'UTC') => formatRestoreTime(t, timezone, Date.now());
const pickDateShown = (hour: number, minute: number) => `at ${formatTime(Date.UTC(1970, 0, 1, hour, minute), 'UTC')}`;

const expectSnoozedTo = (id: string) =>
  expect(snoozeMessages().map((msg) => msg.popTime)).toContain(FAKE_TIMES[id]);

function mockStoredSettings(settings?: Record<string, unknown>) {
  (global.chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(
    settings ? { settings } : {}
  );
}

describe('Popup', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    calendarState.pick = null;
    calendarState.disabled = undefined;
    calendarState.defaultMonth = undefined;
    calendarState.today = undefined;
    mockStoredSettings({ 'start-day': '8:00 AM', timezone: 'UTC' });
    vi.mocked(computeTime).mockImplementation((id: string) => FAKE_TIMES[id]);
    // A snooze that succeeds closes the popup; jsdom's real close() would tear down the document
    vi.spyOn(window, 'close').mockImplementation(() => {});

    // Ensure global chrome mock
    if (!global.chrome) global.chrome = {} as typeof chrome;
    if (!global.chrome.tabs) global.chrome.tabs = {} as typeof chrome.tabs;
    if (!global.chrome.runtime) global.chrome.runtime = {} as typeof chrome.runtime;

    global.chrome.runtime.getURL = vi.fn((path: string) => `chrome-extension://test/${path}`);

    // Mock tabs.query to support callback
    (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockImplementation((query: chrome.tabs.QueryInfo, callback?: (tabs: chrome.tabs.Tab[]) => void) => {
        const tabs = [{ id: 1, url: 'https://example.com', title: 'Test Tab' }] as chrome.tabs.Tab[];
        if (callback) callback(tabs);
        return Promise.resolve(tabs);
    });

    // Mock runtime.sendMessage to support callback
    (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation((_msg: unknown, callback?: (response: unknown) => void) => {
        if (callback) callback(undefined);
    });
  });

  it('renders snooze options', async () => {
    // Popup might fetch settings on mount, so we wait
    render(<Popup />);

    // Expect buttons for snooze options
    // Assuming button text contains "Later today" or similar.
    // Based on knowledge of default app, let's verify headers or buttons.
    // We can use waitFor in case of async rendering
    await waitFor(() => {
        expect(screen.getByText(/Later today/i)).toBeInTheDocument();
        const tomorrow = screen.queryByText(/Tomorrow/i);
        const morning = screen.queryByText(/This morning/i);
        expect(tomorrow || morning).not.toBeNull();
    });
  });

  it('opens the built options page on the settings tab from the Settings button', async () => {
    const { container } = render(<Popup />);
    const settingsButton = container.querySelector('svg.lucide-settings')?.closest('button');
    expect(settingsButton).toBeTruthy();

    fireEvent.click(settingsButton!);

    await waitFor(() => expect(global.chrome.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://test/src/options/index.html#settings',
    }));
  });

  // Inbox and Settings share one options tab: an open one is brought forward and switched by its
  // hash (keeping its query), so neither button stacks up a second options page. Each case starts
  // on the other view. The tab update and window focus never settle here: both must go out at once,
  // since the toolbar popup can close as soon as the options tab takes focus.
  describe('with an options tab already open', () => {
    const openOn = (hash: string) => {
      (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, windowId: 1, url: 'https://example.com' },
        { id: 7, windowId: 3, url: `chrome-extension://test/src/options/index.html?welcome${hash}` },
      ] as chrome.tabs.Tab[]);
      global.chrome.tabs.update = vi.fn(() => new Promise<chrome.tabs.Tab>(() => {}));
      global.chrome.windows.update = vi.fn(() => new Promise<chrome.windows.Window>(() => {}));
    };
    const expectSwitchedTo = async (hash: string) => {
      await waitFor(() => expect(global.chrome.tabs.update).toHaveBeenCalledWith(7, {
        url: `chrome-extension://test/src/options/index.html?welcome${hash}`,
        active: true,
      }));
      expect(global.chrome.windows.update).toHaveBeenCalledWith(3, { focused: true });
      expect(global.chrome.tabs.create).not.toHaveBeenCalled();
    };

    it.each([
      ['Settings', '#snoozed-tabs', '#settings'],
      ['Snoozed tabs', '#settings', '#snoozed-tabs'],
    ])('the %s button switches that tab from %s to %s and focuses its window', async (name, from, to) => {
      openOn(from);
      render(<Popup />);
      await screen.findByText('Later today');
      fireEvent.click(screen.getByRole('button', { name }));

      await expectSwitchedTo(to);
    });

    it.each([
      [',', '#snoozed-tabs', '#settings'],
      ['i', '#settings', '#snoozed-tabs'],
    ])('the %s key switches that tab from %s to %s', async (key, from, to) => {
      openOn(from);
      render(<Popup />);
      await screen.findByText('L'); // settings have loaded
      fireEvent.keyDown(window, { key });

      await expectSwitchedTo(to);
    });
  });

  // From an incognito window Chrome puts the extension page in a regular window, which tabs.create
  // does not bring forward
  it('focuses the window a new options tab opened in', async () => {
    (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (global.chrome.tabs.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 11, windowId: 4 });
    global.chrome.windows.update = vi.fn().mockResolvedValue({ id: 4 });
    render(<Popup />);
    await screen.findByText('Later today');
    fireEvent.click(screen.getByRole('button', { name: 'Snoozed tabs' }));

    await waitFor(() => expect(global.chrome.windows.update).toHaveBeenCalledWith(4, { focused: true }));
  });

  it('opens a new options tab rather than reuse a tab whose path only starts like it', async () => {
    (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 5, windowId: 1, url: 'chrome-extension://test/src/options/index.html.bak#settings' },
    ] as chrome.tabs.Tab[]);
    global.chrome.tabs.update = vi.fn();
    render(<Popup />);
    await screen.findByText('Later today');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    await waitFor(() => expect(global.chrome.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://test/src/options/index.html#settings',
    }));
    expect(global.chrome.tabs.update).not.toHaveBeenCalled();
  });

  it('leaves every tab alone when the options page URL cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 1, windowId: 1, url: 'https://example.com' },
    ] as chrome.tabs.Tab[]);
    global.chrome.tabs.update = vi.fn();
    render(<Popup />);
    await screen.findByText('Later today');
    vi.mocked(global.chrome.runtime.getURL).mockImplementation(() => { throw new Error('context invalidated'); });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    await waitFor(() => expect(console.error).toHaveBeenCalledWith('Failed to open options page:', expect.anything()));
    expect(global.chrome.tabs.update).not.toHaveBeenCalled();
    expect(global.chrome.tabs.create).not.toHaveBeenCalled();
  });

  // A double press must not open two options tabs: the second open waits for the first, then
  // finds the tab it created (still loading, so only its pendingUrl names the page). Like Chrome,
  // the tab shows up in queries only once tabs.create has resolved.
  it('opens one options tab when two opens overlap', async () => {
    const created = { id: 9, windowId: 1, url: '', pendingUrl: 'chrome-extension://test/src/options/index.html#settings' };
    let exists = false;
    (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockImplementation(async () => (exists ? [created] : []));
    (global.chrome.tabs.create as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      exists = true;
      return created;
    });
    global.chrome.tabs.update = vi.fn().mockResolvedValue(created);
    global.chrome.windows.update = vi.fn().mockResolvedValue({ id: 1 });
    render(<Popup />);
    await screen.findByText('Later today');

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Snoozed tabs' }));

    await waitFor(() => expect(global.chrome.tabs.update).toHaveBeenCalledWith(9, {
      url: 'chrome-extension://test/src/options/index.html#snoozed-tabs',
      active: true,
    }));
    expect(global.chrome.tabs.create).toHaveBeenCalledTimes(1);
  });

  // The popup reads stored shortcuts without validation (imports are only checked to be string
  // arrays), so they can hold what the editor never writes: a lower-case key, extra keys, a key
  // shared by two options, a value that is not a list.
  describe('stored shortcuts the editor would not write', () => {
    const pickDate = () => screen.getByRole('button', { name: /Pick Date/ });

    it('binds only the first Pick Date key, case-insensitively', async () => {
      mockStoredSettings({ shortcuts: { 'pick-date': ['q', 'X'] } });
      render(<Popup />);
      await waitFor(() => expect(within(pickDate()).getByText('q')).toBeInTheDocument());

      expect(within(pickDate()).queryByText('X')).not.toBeInTheDocument();
      fireEvent.keyDown(window, { key: 'x' });
      expect(screen.queryByText('Mock Calendar')).not.toBeInTheDocument();
      fireEvent.keyDown(window, { key: 'q' });
      expect(await screen.findByText('Mock Calendar')).toBeInTheDocument();
      expect(snoozeMessages()).toHaveLength(0);
    });

    it('lets Pick Date win a key it shares with a snooze option', async () => {
      mockStoredSettings({ shortcuts: { tomorrow: ['Q'], 'pick-date': ['Q'] } });
      render(<Popup />);
      await waitFor(() => expect(within(pickDate()).getByText('Q')).toBeInTheDocument());

      fireEvent.keyDown(window, { key: 'q' });

      expect(await screen.findByText('Mock Calendar')).toBeInTheDocument();
      expect(snoozeMessages()).toHaveLength(0);
    });

    it('does not promote a second Pick Date key past a first that is not a string', async () => {
      mockStoredSettings({ shortcuts: { 'pick-date': [null, 'X'] } });
      render(<Popup />);
      await screen.findByText('L'); // settings have loaded

      expect(within(screen.getByRole('button', { name: /Pick Date/ })).queryByText('X')).not.toBeInTheDocument();
      fireEvent.keyDown(window, { key: 'x' });
      await act(async () => {});
      expect(screen.queryByText('Mock Calendar')).not.toBeInTheDocument();
    });

    it('leaves Pick Date unbound and the other keys working when its first key is not a string', async () => {
      mockStoredSettings({ shortcuts: { 'pick-date': [7, 'X'] } });
      render(<Popup />);
      await screen.findByText('L'); // settings have loaded

      expect(screen.getByRole('button', { name: /Pick Date/ }).querySelector('kbd')).toBeNull();
      fireEvent.keyDown(window, { key: 'x' });
      await act(async () => {});
      expect(screen.queryByText('Mock Calendar')).not.toBeInTheDocument();
      fireEvent.keyDown(window, { key: 't' });
      await waitFor(() => expectSnoozedTo('tomorrow'));
    });

    // US Shift+9 types "(": the Settings key matches only what is typed, so it neither
    // takes the key nor stops the digit reaching Pick Date
    it('gives Shift+digit to Pick Date when Settings holds the symbol it types', async () => {
      mockStoredSettings({ shortcuts: { 'pick-date': ['9'], settings: ['('] } });
      render(<Popup />);
      await screen.findByText('9');

      fireEvent.keyDown(window, { key: '(', code: 'Digit9', shiftKey: true });

      expect(await screen.findByText('Mock Calendar')).toBeInTheDocument();
      expect(global.chrome.tabs.create).not.toHaveBeenCalled();
    });

    it('keeps every string key of a snooze option, an empty one included', async () => {
      mockStoredSettings({ shortcuts: { tomorrow: ['', 'Q'] } });
      render(<Popup />);
      await screen.findByText('Q');

      const tomorrow = screen.getByText('Q').closest('button')!;
      expect(tomorrow.querySelectorAll('kbd')).toHaveLength(2);
      fireEvent.keyDown(window, { key: 'q' });
      await waitFor(() => expectSnoozedTo('tomorrow'));
    });

    // The badge for 7 is the one change from before: it showed, though no key could press it
    it('ignores a stored key that is not a string', async () => {
      mockStoredSettings({ shortcuts: { tomorrow: [7, 'Q'] } });
      render(<Popup />);
      await screen.findByText('Q');

      const badges = screen.getByText('Q').closest('button')!.querySelectorAll('kbd');
      expect(Array.from(badges, (badge) => badge.textContent)).toEqual(['Q']);

      fireEvent.keyDown(window, { key: 'q' });

      await waitFor(() => expectSnoozedTo('tomorrow'));
    });

    // Before, a key press read the non-string first key and threw, so neither key worked
    it('gives Inbox and Settings their default keys when the first stored key is not a string', async () => {
      mockStoredSettings({ shortcuts: { 'snoozed-items': [7, 'Q'], settings: [7, 'Z'] } });
      render(<Popup />);
      await screen.findByText('L'); // settings have loaded

      fireEvent.keyDown(window, { key: 'q' });
      fireEvent.keyDown(window, { key: 'z' });
      // Opening the options page starts by looking for an open one
      await act(async () => {});
      expect(global.chrome.tabs.query).not.toHaveBeenCalled();

      fireEvent.keyDown(window, { key: 'i' });
      await waitFor(() => expect(global.chrome.tabs.create).toHaveBeenCalledWith({
        url: 'chrome-extension://test/src/options/index.html#snoozed-tabs',
      }));
      fireEvent.keyDown(window, { key: ',' });
      await waitFor(() => expect(global.chrome.tabs.create).toHaveBeenCalledWith({
        url: 'chrome-extension://test/src/options/index.html#settings',
      }));
    });

    it('keeps the popup usable when a stored shortcut value is not iterable', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      mockStoredSettings({ shortcuts: { tomorrow: 7 } });
      render(<Popup />);
      await waitFor(() => expect(console.error).toHaveBeenCalledWith('Failed to load settings:', expect.anything()));

      fireEvent.click(screen.getByText('Later today'));

      await waitFor(() => expectSnoozedTo('later-today'));
    });
  });

  it('opens the snoozed tabs and settings from their keys', async () => {
    mockStoredSettings({ shortcuts: { 'snoozed-items': ['K'], settings: ['G'] } });
    render(<Popup />);
    await screen.findByText('L'); // settings have loaded

    fireEvent.keyDown(window, { key: 'k' });
    await waitFor(() => expect(global.chrome.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://test/src/options/index.html#snoozed-tabs',
    }));
    fireEvent.keyDown(window, { key: 'g' });
    await waitFor(() => expect(global.chrome.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://test/src/options/index.html#settings',
    }));
  });

  it('shows no key badge on Pick Date when it has no shortcut', async () => {
    mockStoredSettings({ shortcuts: { 'pick-date': [] } });
    render(<Popup />);
    await screen.findByText('L'); // settings have loaded

    expect(screen.getByRole('button', { name: /Pick Date/ }).querySelector('kbd')).toBeNull();
  });

  it('snoozes with a stored shortcut without waiting for the service worker', async () => {
    // The service worker never answers: a cold or swapped-out worker must not delay shortcuts.
    (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(() => {});
    mockStoredSettings({ shortcuts: { tomorrow: ['X'] } });
    const tomorrow = new Date('2099-01-02T08:00:00Z');
    vi.mocked(computeTime).mockImplementation((key: string) => (key === 'tomorrow' ? tomorrow.getTime() : 0));

    render(<Popup />);
    await screen.findByText('X');
    fireEvent.keyDown(window, { key: 'x' });

    await waitFor(() => {
      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'snooze',
          tab: expect.objectContaining({ id: 1 }),
          popTime: tomorrow.getTime(),
        }),
        expect.any(Function)
      );
    });
    expect(global.chrome.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'getSettings' }),
      expect.anything()
    );
  });

  it('keeps reassigned keys inactive until stored settings arrive', async () => {
    // Pick Date moved to X and P given to Tomorrow: P must not open the calendar meanwhile.
    // Midday, so the Tomorrow row keeps its name (before start-day it reads This morning).
    // Only Date is faked: findByText below still needs real timers.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2024, 0, 1, 12, 0));
    let resolveStorage: (value: Record<string, unknown>) => void = () => {};
    (global.chrome.storage.local.get as ReturnType<typeof vi.fn>).mockReturnValue(
      new Promise((resolve) => { resolveStorage = resolve; })
    );

    render(<Popup />);
    // Default keys for Pick Date, Inbox, Settings and a snooze option: none may act yet.
    for (const key of ['p', 'i', ',', 't']) {
      fireEvent.keyDown(window, { key });
    }
    await act(async () => {});
    expect(screen.queryByText('Mock Calendar')).not.toBeInTheDocument();
    expect(snoozeMessages()).toHaveLength(0);
    expect(global.chrome.tabs.create).not.toHaveBeenCalled();
    expect(global.chrome.tabs.query).not.toHaveBeenCalled();
    expect(global.chrome.runtime.sendMessage).not.toHaveBeenCalled();
    // Pick Date does not open on a click either (it would use the default start-day), and no row
    // shows a time drawn from defaults
    fireEvent.click(screen.getByText('Pick Date'));
    await act(async () => {});
    expect(screen.queryByText('Mock Calendar')).not.toBeInTheDocument();
    for (const name of [/Later today/, /Tomorrow/, /Pick Date/]) {
      expect(within(screen.getByRole('button', { name })).queryByText(/\d:\d\d/)).toBeNull();
    }

    await act(async () => {
      resolveStorage({ settings: { 'start-day': '8:30 AM', timezone: 'UTC', shortcuts: { 'pick-date': ['X'], tomorrow: ['P'] } } });
    });
    expect(screen.getByRole('button', { name: /Pick Date/ })).toHaveTextContent(pickDateShown(8, 30));
    fireEvent.keyDown(window, { key: 'x' });

    expect(await screen.findByText('Mock Calendar')).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('falls back to default shortcuts when reading settings fails', async () => {
    (global.chrome.storage.local.get as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('storage unavailable'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    render(<Popup />);

    expect(await screen.findByText('T')).toBeInTheDocument();
  });

  it('uses unified defaults when settings are missing (Start Day = 8am)', async () => {
    // Regression Test: Ensure fallback matches DEFAULT_SETTINGS (8:00 AM), not old hardcoded 9:00 AM.
    // Scenario: Current time 08:30.
    // If fallback is 9:00 AM -> 8 < 9 -> isEarlyMorning=true -> "This morning"
    // If fallback is 8:00 AM -> 8 < 8 -> isEarlyMorning=false -> "Tomorrow"

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T08:30:00')); // 8:30 AM

    mockStoredSettings(); // nothing stored yet

    render(<Popup />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // Since we fixed the fallback to 8, we expect "Tomorrow" NOT "This morning"
    expect(screen.getByText('Tomorrow')).toBeInTheDocument();
    expect(screen.queryByText('This morning')).not.toBeInTheDocument();

    vi.useRealTimers();
  });

  // TODO: This test needs to mock @/messages.sendMessage instead of chrome.runtime.sendMessage
  // The Popup component uses the messages.ts wrapper, not direct chrome API calls
  it.skip('calls snooze function when an option is clicked', async () => {
    render(<Popup />);

    await waitFor(() => {
        expect(screen.getByText(/Later today/i)).toBeInTheDocument();
    });

    const laterTodayText = screen.getByText(/Later today/i);
    const button = laterTodayText.closest('button');
    fireEvent.click(button!);

    await waitFor(() => {
        expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'snooze',
                tab: expect.objectContaining({ id: 1 })
            }),
            expect.any(Function)
        );
    });
  });

  it('updates labels for early morning and weekend', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-06T06:00:00Z'));

    mockStoredSettings({ 'start-day': '8:00 AM', 'end-day': '6:00 PM', timezone: 'UTC' });

    render(<Popup />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('This morning')).toBeInTheDocument();
    expect(screen.getByText('Next weekend')).toBeInTheDocument();

    const morning = screen.getByText('This morning');
    const evening = screen.getByText('This evening');
    expect(
      morning.compareDocumentPosition(evening) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    vi.useRealTimers();
  });

  it('shows This morning until start-day minutes pass, not just its hour', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T08:15:00Z'));
    mockStoredSettings({ 'start-day': '8:30 AM', timezone: 'UTC' });

    render(<Popup />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('This morning')).toBeInTheDocument();

    vi.useRealTimers();
  });

  it('keeps This evening until end-day minutes pass, not just its hour', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-05T17:10:00Z'));
    mockStoredSettings({ 'start-day': '8:00 AM', 'end-day': '5:30 PM', timezone: 'UTC' });

    render(<Popup />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('This evening')).toBeInTheDocument();

    vi.useRealTimers();
  });

  it('decides This morning by the hour in the stored timezone', async () => {
    // 7 AM there is before start-day; the system clock reads past 2 PM at that moment.
    vi.useFakeTimers();
    vi.setSystemTime(fromZonedTime(new Date(2024, 0, 10, 7, 0), OTHER_TZ));
    mockStoredSettings({ 'start-day': '8:00 AM', timezone: OTHER_TZ });

    render(<Popup />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('This morning')).toBeInTheDocument();
    expect(screen.queryByText('Tomorrow')).not.toBeInTheDocument();

    vi.useRealTimers();
  });

  // Same cases as computeTime's tests in timeUtils.test.ts, with the real computeTime: the label
  // names the day the snooze is sent for.
  describe('with the real computeTime across DST', () => {
    beforeEach(async () => {
      const actual = await vi.importActual<typeof import('../utils/timeUtils')>('../utils/timeUtils');
      vi.mocked(computeTime).mockImplementation(actual.computeTime);
      vi.spyOn(window, 'close').mockImplementation(() => {});
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    });

    const renderAt = async (host: string, now: number, settings: Record<string, unknown>) => {
      vi.stubEnv('TZ', host);
      vi.useFakeTimers();
      vi.setSystemTime(now);
      mockStoredSettings(settings);
      render(<Popup />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
    };

    it.each([
      ['This morning while start-day is ahead, though the settings wall time falls in a host gap', 'America/New_York', 'UTC', Date.UTC(2026, 2, 8, 2, 15), 'This morning', Date.UTC(2026, 2, 8, 2, 30)],
      ['Tomorrow once start-day has passed, though the wall clock reads earlier in a fold', 'UTC', 'Australia/Melbourne', Date.UTC(2026, 3, 4, 16, 15), 'Tomorrow', Date.UTC(2026, 3, 5, 16, 30)],
      ['This morning while start-day, skipped by the settings-zone gap, is still ahead', 'UTC', 'America/New_York', Date.UTC(2026, 2, 8, 7, 15), 'This morning', Date.UTC(2026, 2, 8, 7, 30)],
    ])('shows %s and snoozes for that day', async (_label, host, timezone, now, shown, popTime) => {
      await renderAt(host, now, { 'start-day': '2:30 AM', timezone });

      expect(screen.queryByText(shown === 'Tomorrow' ? 'This morning' : 'Tomorrow')).not.toBeInTheDocument();
      fireEvent.click(screen.getByText(shown));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'snooze', popTime }),
        expect.any(Function)
      );
    });

    // end-day 2:30 AM in New York falls in the 2026-03-08 gap and resolves to 03:30 EDT (07:30Z);
    // the wall clock already reads 03:15 at 07:15Z.
    it.each([
      ['before', Date.UTC(2026, 2, 8, 7, 15), true],
      ['at', Date.UTC(2026, 2, 8, 7, 30), false],
    ])('shows This evening only %s the resolved end-day instant', async (_label, now, shown) => {
      await renderAt('UTC', now, { 'end-day': '2:30 AM', timezone: 'America/New_York' });

      expect(screen.queryByText('This evening') !== null).toBe(shown);
    });

    // Settings UTC on hosts where the UTC wall time does not exist: the popup's day comes from the
    // settings zone alone. Nuuk springs forward from 23:00 to 00:00 local on 2026-03-28
    // (2026-03-29T01:00Z), so its clock never reads 23:15 that night; Singapore skipped
    // 23:30-24:00 on 1981-12-31; Apia skipped all of 2011-12-30.
    it('opens Pick Date on the settings-zone day while the host clock jumps', async () => {
      await renderAt('America/Nuuk', Date.UTC(2026, 2, 28, 23, 15), { timezone: 'UTC' });
      fireEvent.click(screen.getByText('Pick Date'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      const { today, defaultMonth } = calendarState;
      expect([today?.getFullYear(), today?.getMonth(), today?.getDate()]).toEqual([2026, 2, 28]);
      expect([defaultMonth?.getFullYear(), defaultMonth?.getMonth()]).toEqual([2026, 2]);
    });

    it('opens Pick Date on the settings-zone month across a host gap at the year boundary', async () => {
      await renderAt('Asia/Singapore', Date.UTC(1981, 11, 31, 23, 40), { 'start-day': '11:50 PM', timezone: 'UTC' });
      fireEvent.click(screen.getByText('Pick Date'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      const { defaultMonth } = calendarState;
      expect([defaultMonth?.getFullYear(), defaultMonth?.getMonth()]).toEqual([1981, 11]);
    });

    // Monday 2026-01-05 10:00 in Melbourne (UTC+11), on a UTC host
    const restoreNow = Date.UTC(2026, 0, 4, 23, 0);
    const restoreSettings = { 'start-day': '8:30 AM', 'end-day': '6:00 PM', timezone: 'Australia/Melbourne' };

    // Tuesday 2026-01-06 10:00 in Melbourne (UTC+11), so Next Monday and In a week fall on different days
    const tuesdayNow = Date.UTC(2026, 0, 5, 23, 0);

    it.each([
      ['Later today', Date.UTC(2026, 0, 6, 0, 0)], // 11:00 AM Tuesday
      ['This evening', Date.UTC(2026, 0, 6, 7, 0)], // 6:00 PM Tuesday
      ['Tomorrow', Date.UTC(2026, 0, 6, 21, 30)], // Wednesday 8:30 AM
      ['This weekend', Date.UTC(2026, 0, 9, 21, 30)], // Saturday 8:30 AM
      ['Next Monday', Date.UTC(2026, 0, 11, 21, 30)], // Monday 12th 8:30 AM
      ['In a week', Date.UTC(2026, 0, 12, 21, 30)], // Tuesday 13th 8:30 AM
      ['In a month', Date.UTC(2026, 1, 5, 21, 30)], // Friday 6 February 8:30 AM
    ])('shows %s restoring at its own time, in the settings timezone, and snoozes to it', async (label, popTime) => {
      await renderAt('UTC', tuesdayNow, restoreSettings);
      const row = screen.getByRole('button', { name: new RegExp(label) });
      expect(row).toHaveTextContent(shown(popTime, 'Australia/Melbourne'));

      fireEvent.click(row);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'snooze', popTime }),
        expect.any(Function)
      );
    });

    it("shows the row times in the user's default locale", async () => {
      // A French default locale: a call that leaves the locale to the default gets fr-FR, while one
      // that names a locale (an "en-US" fallback, say) keeps it
      const toLocaleString = Date.prototype.toLocaleString;
      vi.spyOn(Date.prototype, 'toLocaleString').mockImplementation(function (this: Date, locales, options) {
        return toLocaleString.call(this, locales ?? 'fr-FR', options);
      });
      await renderAt('UTC', tuesdayNow, restoreSettings);

      // In a week: Tuesday 13 January 8:30 AM in Melbourne
      expect(screen.getByRole('button', { name: /In a week/ })).toHaveTextContent(/13 janv\.,\s8:30\sAM/);
    });

    it('shows Pick Date at start-day', async () => {
      await renderAt('UTC', tuesdayNow, restoreSettings);

      expect(screen.getByRole('button', { name: /Pick Date/ })).toHaveTextContent(pickDateShown(8, 30));
    });

    it('snoozes with the settings its rows were drawn from, without reading storage again', async () => {
      await renderAt('UTC', restoreNow, restoreSettings);
      const row = screen.getByRole('button', { name: /Tomorrow/ });
      expect(row).toHaveTextContent(shown(Date.UTC(2026, 0, 5, 21, 30), 'Australia/Melbourne'));
      // A later read would give another start-day (or fail and fall back to defaults)
      mockStoredSettings({ 'start-day': '7:00 AM', timezone: 'UTC' });
      const reads = vi.mocked(global.chrome.storage.local.get).mock.calls.length;

      fireEvent.click(row);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'snooze', popTime: Date.UTC(2026, 0, 5, 21, 30) }),
        expect.any(Function)
      );
      expect(vi.mocked(global.chrome.storage.local.get).mock.calls.length).toBe(reads);
    });

    it('redraws the rows each minute, so an open popup crosses start-day with them', async () => {
      // 8:29:30 AM in UTC, start-day 8:30 AM: This morning, until the minute turns
      await renderAt('UTC', Date.UTC(2026, 0, 5, 8, 29, 30), { 'start-day': '8:30 AM', timezone: 'UTC' });
      expect(screen.getByRole('button', { name: /This morning/ })).toHaveTextContent(shown(Date.UTC(2026, 0, 5, 8, 30)));
      expect(screen.getByRole('button', { name: /Later today/ })).toHaveTextContent(shown(Date.UTC(2026, 0, 5, 9, 29)));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });

      expect(screen.queryByText('This morning')).not.toBeInTheDocument();
      const tomorrow = screen.getByRole('button', { name: /Tomorrow/ });
      expect(tomorrow).toHaveTextContent(shown(Date.UTC(2026, 0, 6, 8, 30)));
      expect(screen.getByRole('button', { name: /Later today/ })).toHaveTextContent(shown(Date.UTC(2026, 0, 5, 9, 30)));
      fireEvent.click(tomorrow);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'snooze', popTime: Date.UTC(2026, 0, 6, 8, 30) }),
        expect.any(Function)
      );
    });

    // The rows redraw on a timer; a click that lands after the minute turned but before that
    // redraw sees the old row, so it redraws instead of sending the old row's promise.
    it.each([
      ['This morning', { 'start-day': '8:30 AM', timezone: 'UTC' }, Date.UTC(2026, 0, 5, 8, 29, 30), Date.UTC(2026, 0, 5, 8, 30)],
      ['This evening', { 'end-day': '5:00 PM', timezone: 'UTC' }, Date.UTC(2026, 0, 5, 16, 59, 30), Date.UTC(2026, 0, 5, 17, 0)],
    ])('redraws instead of snoozing when %s is clicked after its cutoff, before the redraw', async (label, settings, opened, cutoff) => {
      await renderAt('UTC', opened, settings);
      vi.setSystemTime(cutoff); // the clock moves, the redraw timer has not run

      fireEvent.click(screen.getByText(label));
      await act(async () => {});

      expect(global.chrome.tabs.query).not.toHaveBeenCalled();
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    });

    it('snoozes an unchanged row clicked after the minute turned, before the redraw', async () => {
      await renderAt('UTC', Date.UTC(2026, 0, 5, 10, 0, 30), { 'start-day': '8:30 AM', timezone: 'UTC' });
      vi.setSystemTime(Date.UTC(2026, 0, 5, 10, 1, 5)); // the redraw timer has not run

      fireEvent.click(screen.getByText('Tomorrow'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'snooze', popTime: Date.UTC(2026, 0, 6, 8, 30) }),
        expect.any(Function)
      );
    });

    it('redraws Later today instead of snoozing once its minute has moved on, then snoozes at the new time', async () => {
      await renderAt('UTC', Date.UTC(2026, 0, 5, 10, 0, 30), { timezone: 'UTC' });
      const laterToday = () => screen.getByRole('button', { name: /Later today/ });
      expect(laterToday()).toHaveTextContent(shown(Date.UTC(2026, 0, 5, 11, 0)));
      vi.setSystemTime(Date.UTC(2026, 0, 5, 10, 1, 5)); // the redraw timer has not run

      fireEvent.click(laterToday());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(global.chrome.runtime.sendMessage).not.toHaveBeenCalled();
      expect(laterToday()).toHaveTextContent(shown(Date.UTC(2026, 0, 5, 11, 1)));

      fireEvent.click(laterToday());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'snooze', popTime: Date.UTC(2026, 0, 5, 11, 1) }),
        expect.any(Function)
      );
    });

    it('opens Pick Date on the day of the click, though the rows were drawn the day before', async () => {
      await renderAt('UTC', Date.UTC(2026, 0, 31, 23, 59, 30), { timezone: 'UTC' });
      vi.setSystemTime(Date.UTC(2026, 1, 1, 0, 0, 10)); // the redraw timer has not run

      fireEvent.click(screen.getByText('Pick Date'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      const { today, defaultMonth } = calendarState;
      expect([today?.getFullYear(), today?.getMonth(), today?.getDate()]).toEqual([2026, 1, 1]);
      expect([defaultMonth?.getFullYear(), defaultMonth?.getMonth()]).toEqual([2026, 1]);
    });

    it('keeps the times and settings-dependent clicks when a stored shortcut is malformed', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await renderAt('UTC', Date.UTC(2026, 0, 5, 10, 0, 30), { 'start-day': '8:30 AM', timezone: 'UTC', shortcuts: { tomorrow: 7 } });
      const tomorrow = screen.getByRole('button', { name: /Tomorrow/ });
      expect(tomorrow).toHaveTextContent(shown(Date.UTC(2026, 0, 6, 8, 30)));

      fireEvent.click(tomorrow);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(console.error).toHaveBeenCalledWith('Failed to load settings:', expect.anything());
      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'snooze', popTime: Date.UTC(2026, 0, 6, 8, 30) }),
        expect.any(Function)
      );
    });

    describe('before settings load', () => {
      let resolveStorage: (value: Record<string, unknown>) => void;

      const renderPending = async (now: number) => {
        vi.stubEnv('TZ', 'UTC');
        vi.useFakeTimers();
        vi.setSystemTime(now);
        vi.mocked(global.chrome.storage.local.get).mockReturnValue(
          new Promise((resolve) => { resolveStorage = resolve; }) as never
        );
        render(<Popup />);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
      };

      it('snoozes Later today from the click clock, since it needs no settings', async () => {
        await renderPending(Date.UTC(2026, 0, 5, 10, 0, 30));
        vi.setSystemTime(Date.UTC(2026, 0, 5, 10, 2, 10));

        fireEvent.click(screen.getByText('Later today'));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });

        expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
          expect.objectContaining({ action: 'snooze', popTime: Date.UTC(2026, 0, 5, 11, 2) }),
          expect.any(Function)
        );
      });

      it('leaves an option that needs settings until they load, then snoozes it with them', async () => {
        await renderPending(Date.UTC(2026, 0, 5, 10, 0, 30));

        fireEvent.click(screen.getByText('Tomorrow'));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
        expect(global.chrome.tabs.query).not.toHaveBeenCalled();

        await act(async () => {
          resolveStorage({ settings: { 'start-day': '8:30 AM', timezone: 'Australia/Melbourne' } });
          await vi.advanceTimersByTimeAsync(0);
        });
        fireEvent.click(screen.getByText('Tomorrow'));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
        // 10:00 UTC is 9:00 PM Monday in Melbourne: Tuesday 8:30 AM there
        expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
          expect.objectContaining({ action: 'snooze', popTime: Date.UTC(2026, 0, 5, 21, 30) }),
          expect.any(Function)
        );
      });
    });

    it('needs a fresh press to snooze after a press that only redrew a stale row', async () => {
      await renderAt('UTC', Date.UTC(2026, 0, 5, 8, 29, 30), { 'start-day': '8:30 AM', timezone: 'UTC' });
      vi.setSystemTime(Date.UTC(2026, 0, 5, 8, 30)); // This morning has passed; no redraw yet

      fireEvent.keyDown(window, { key: 't' }); // redraws: This morning becomes Tomorrow
      fireEvent.keyDown(window, { key: 't', repeat: true }); // the key is still held
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(global.chrome.tabs.query).not.toHaveBeenCalled();
      expect(screen.getByText('Tomorrow')).toBeInTheDocument();

      fireEvent.keyUp(window, { key: 't' });
      fireEvent.keyDown(window, { key: 't' });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'snooze', popTime: Date.UTC(2026, 0, 6, 8, 30) }),
        expect.any(Function)
      );
    });

    it('lets a held Enter click an option only once', async () => {
      await renderAt('UTC', Date.UTC(2026, 0, 5, 10, 0, 30), { timezone: 'UTC' });
      const tomorrow = screen.getByRole('button', { name: /Tomorrow/ });

      // fireEvent returns false when the default action (the button's click) was prevented
      expect(fireEvent.keyDown(tomorrow, { key: 'Enter' })).toBe(true);
      expect(fireEvent.keyDown(tomorrow, { key: 'Enter', repeat: true })).toBe(false);
    });

    it('keeps a held Enter that opened Pick Date from choosing the day that takes focus', async () => {
      await renderAt('UTC', Date.UTC(2026, 0, 5, 10, 0, 30), { timezone: 'UTC' });
      fireEvent.click(screen.getByText('Pick Date')); // as the first Enter's click would
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      const day = screen.getByText('Mock Calendar');

      expect(fireEvent.keyDown(day, { key: 'Enter', repeat: true })).toBe(false);
      expect(fireEvent.keyDown(day, { key: 'Enter' })).toBe(true);
    });

    it('moves focus to a surviving option when the minute redraw removes the focused one', async () => {
      await renderAt('UTC', Date.UTC(2026, 0, 5, 16, 59, 30), { 'end-day': '5:00 PM', timezone: 'UTC' });
      act(() => screen.getByRole('button', { name: /This evening/ }).focus());

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });

      expect(screen.queryByText('This evening')).not.toBeInTheDocument();
      const laterToday = screen.getByRole('button', { name: /Later today/ });
      expect(laterToday).toHaveFocus();
      expect(laterToday.tabIndex).toBe(0);
    });

    it('leaves focus alone when the minute redraw removes a row the user had already left', async () => {
      await renderAt('UTC', Date.UTC(2026, 0, 5, 16, 59, 30), { 'end-day': '5:00 PM', timezone: 'UTC' });
      act(() => screen.getByRole('button', { name: /This evening/ }).focus());
      act(() => (document.activeElement as HTMLElement).blur());

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });

      expect(screen.queryByText('This evening')).not.toBeInTheDocument();
      expect(document.body).toHaveFocus();
      expect(screen.getByRole('button', { name: /Later today/ }).tabIndex).toBe(0);
    });

    it('keeps the remembered Tab stop when the minute redraw drops a row before it', async () => {
      await renderAt('UTC', Date.UTC(2026, 0, 5, 16, 59, 30), { 'end-day': '5:00 PM', timezone: 'UTC' });
      const pickDate = screen.getByRole('button', { name: /Pick Date/ });
      act(() => pickDate.focus());
      act(() => document.getElementById('scope-selected')!.focus());

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });

      expect(screen.queryByText('This evening')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Pick Date/ }).tabIndex).toBe(0);
    });

    it('labels and snoozes This weekend from a settings-zone Friday while the host skips to Saturday', async () => {
      await renderAt('Pacific/Apia', Date.UTC(2011, 11, 30, 12, 0), { timezone: 'UTC' });

      expect(screen.queryByText('Next weekend')).not.toBeInTheDocument();
      fireEvent.click(screen.getByText('This weekend'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'snooze', popTime: Date.UTC(2011, 11, 31, 8, 0) }),
        expect.any(Function)
      );
    });
  });

  it.each([
    ['10:00', true],
    ['17:30', false],
  ])('treats a corrupt end-day as the default 5 PM (at %s, This evening shown: %s)', async (clock, shown) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`2024-01-05T${clock}:00Z`));
    mockStoredSettings({ 'start-day': '8:00 AM', 'end-day': 'garbage', timezone: 'UTC' });

    render(<Popup />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.queryByText('This evening') !== null).toBe(shown);

    vi.useRealTimers();
  });

  it('keeps This evening until the stored end-day, not the default one', async () => {
    // 5:30 PM is past the default end-day (5 PM) but before the stored one (6 PM).
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-05T17:30:00Z'));
    mockStoredSettings({ 'start-day': '8:00 AM', 'end-day': '6:00 PM', timezone: 'UTC' });

    render(<Popup />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('This evening')).toBeInTheDocument();

    vi.useRealTimers();
  });

  it('returns to the chosen Window scope when Shift is released', async () => {
    render(<Popup />);
    await screen.findByText('Window');
    const windowScope = document.getElementById('scope-window');

    fireEvent.click(screen.getByText('Window'));
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    fireEvent.keyUp(window, { key: 'Shift' });

    expect(windowScope).toHaveAttribute('aria-checked', 'true');
  });

  describe('keyboard focus', () => {
    const option = (name: RegExp) => screen.getByRole('button', { name });

    it('snoozes the option that has focus, not the one the arrows last reached', async () => {
      const user = userEvent.setup();
      vi.spyOn(window, 'close').mockImplementation(() => {});
      render(<Popup />);
      await screen.findByText('Later today');

      await user.keyboard('{ArrowDown}');
      option(/In a week/).focus(); // e.g. Tab moved focus elsewhere
      await user.keyboard('{Enter}');

      await waitFor(() => expect(snoozeMessages()).toHaveLength(1));
      expectSnoozedTo('in-a-week');
    });

    it('moves focus through the options with the arrow keys, wrapping at the ends', async () => {
      const user = userEvent.setup();
      render(<Popup />);
      await screen.findByText('Later today');

      await user.keyboard('{ArrowDown}');
      expect(option(/Later today/)).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(option(/Pick Date/)).toHaveFocus();
      await user.keyboard('{ArrowDown}');
      expect(option(/Later today/)).toHaveFocus();
    });

    it('moves from a focused scope radio into the options, leaving the scope as it was', async () => {
      const user = userEvent.setup();
      vi.spyOn(window, 'close').mockImplementation(() => {});
      render(<Popup />);
      await screen.findByText('Later today');

      document.getElementById('scope-selected')!.focus();
      await user.keyboard('{ArrowDown}');

      expect(option(/Later today/)).toHaveFocus();
      expect(document.getElementById('scope-selected')).toHaveAttribute('data-state', 'checked');
      await user.keyboard('{Enter}');
      await waitFor(() => expectSnoozedTo('later-today'));
    });

    it('opens the calendar for the window scope on Shift+Enter at Pick Date', async () => {
      const user = userEvent.setup();
      vi.spyOn(window, 'close').mockImplementation(() => {});
      calendarState.pick = new Date(2100, 0, 1);
      render(<Popup />);
      await screen.findByText('Later today');

      await user.keyboard('{ArrowUp}{Shift>}{Enter}{/Shift}');
      await user.click(await screen.findByText('Mock Calendar'));

      // Window scope queries the whole window, not just the highlighted tabs.
      await waitFor(() => expect(global.chrome.tabs.query).toHaveBeenCalled());
      expect(vi.mocked(global.chrome.tabs.query).mock.calls[0][0]).toEqual({ currentWindow: true });
    });

    // SPEC: "Shift + P or window scope": a bare key keeps a chosen window scope for the calendar
    it.each([
      ['Shift+P', () => fireEvent.keyDown(window, { key: 'P', shiftKey: true })],
      // Releasing Shift returns the popup to Selected; the open calendar keeps Window
      ['Shift+P, then Shift released before the pick', () => {
        fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
        fireEvent.keyDown(window, { key: 'P', shiftKey: true });
        fireEvent.keyUp(window, { key: 'Shift' });
        expect(document.getElementById('scope-selected')).toHaveAttribute('aria-checked', 'true');
      }],
      ['P with Window chosen', () => {
        fireEvent.keyDown(window, { key: 'ArrowRight' });
        fireEvent.keyDown(window, { key: 'p' });
      }],
    ])('opens the calendar for the window scope on %s', async (_how, open) => {
      const user = userEvent.setup();
      vi.spyOn(window, 'close').mockImplementation(() => {});
      calendarState.pick = new Date(2100, 0, 1);
      render(<Popup />);
      await screen.findByText('P');

      open();
      await user.click(await screen.findByText('Mock Calendar'));

      await waitFor(() => expect(global.chrome.tabs.query).toHaveBeenCalled());
      expect(vi.mocked(global.chrome.tabs.query).mock.calls[0][0]).toEqual({ currentWindow: true });
    });

    it('keeps the options as one tab stop that remembers the last focused option', async () => {
      const user = userEvent.setup();
      render(<Popup />);
      await screen.findByText('Later today');

      await user.keyboard('{ArrowDown}{ArrowDown}');
      const tabStops = screen
        .getAllByRole('button')
        .filter((b) => /Later today|Tomorrow|morning|evening|weekend|Monday|In a|Pick Date/.test(b.textContent ?? ''))
        .filter((b) => b.tabIndex === 0);
      expect(tabStops).toHaveLength(1);
      expect(tabStops[0]).toHaveFocus();
    });
  });

  describe('closing after a snooze', () => {
    async function clickLaterToday() {
      render(<Popup />);
      fireEvent.click((await screen.findByText('Later today')).closest('button')!);
    }

    it('keeps the popup open and shows an error when every snooze fails', async () => {
      const close = vi.spyOn(window, 'close').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(
        (_msg: unknown, callback?: (response: unknown) => void) => callback?.({ error: 'boom' })
      );

      await clickLaterToday();

      expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't snooze/i);
      expect(screen.queryByText('Snoozing...')).not.toBeInTheDocument();
      expect(close).not.toHaveBeenCalled();
    });

    it.each([
      [1, "Couldn't snooze this tab. Please try again."],
      [2, "Couldn't snooze these tabs. Please try again."],
    ])('words the failure for %i tab(s)', async (count, message) => {
      vi.spyOn(window, 'close').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue(
        Array.from({ length: count }, (_, i) => ({
          id: i + 1, url: `https://example.com/${i}`, title: `Tab ${i}`, index: i,
        }))
      );
      (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(
        (_msg: unknown, callback?: (response: unknown) => void) => callback?.({ error: 'boom' })
      );

      await clickLaterToday();

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
    });

    it('reports an unexpected error and lets the user retry', async () => {
      const close = vi.spyOn(window, 'close').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'));

      await clickLaterToday();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Something went wrong. Please try again.'
      );
      expect(close).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('Later today').closest('button')!);
      await waitFor(() => expect(global.chrome.tabs.query).toHaveBeenCalledTimes(2));
    });

    it('words the restricted-page message for several pages', async () => {
      vi.spyOn(window, 'close').mockImplementation(() => {});
      (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, url: 'chrome://extensions', title: 'Extensions', index: 0 },
        { id: 2, url: 'chrome://settings', title: 'Settings', index: 1 },
      ]);

      await clickLaterToday();

      expect(await screen.findByRole('alert')).toHaveTextContent("These pages can't be snoozed.");
    });

    it.each([
      ['clicking the other scope', () => fireEvent.click(screen.getByText('Window'))],
      ['the arrow key', () => fireEvent.keyDown(window, { key: 'ArrowRight' })],
    ])('clears the error when the scope is switched by %s', async (_how, switchScope) => {
      vi.spyOn(window, 'close').mockImplementation(() => {});
      (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, url: 'chrome://extensions', title: 'Extensions', index: 0 },
      ]);

      await clickLaterToday();
      await screen.findByRole('alert');
      switchScope();

      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    });

    it('keeps the error when Shift is released after a Shift-snooze', async () => {
      vi.spyOn(window, 'close').mockImplementation(() => {});
      mockStoredSettings({ shortcuts: { tomorrow: ['X'] } });
      (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, url: 'chrome://extensions', title: 'Extensions', index: 0 },
      ]);
      render(<Popup />);
      await screen.findByText('X');

      // Holding Shift only borrows the window scope for one snooze.
      fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
      fireEvent.keyDown(window, { key: 'X', shiftKey: true });
      await screen.findByRole('alert');
      fireEvent.keyUp(window, { key: 'Shift' });

      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    it('keeps the popup open when only restricted pages are in scope', async () => {
      const close = vi.spyOn(window, 'close').mockImplementation(() => {});
      (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, url: 'chrome://extensions', title: 'Extensions', index: 0 },
      ]);

      await clickLaterToday();

      expect(await screen.findByRole('alert')).toHaveTextContent("This page can't be snoozed.");
      expect(global.chrome.runtime.sendMessage).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
    });

    it('closes the popup when at least one tab is snoozed', async () => {
      const close = vi.spyOn(window, 'close').mockImplementation(() => {});
      (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, url: 'chrome://extensions', title: 'Extensions', index: 0 },
        { id: 2, url: 'https://example.com', title: 'Example', index: 1 },
      ]);

      await clickLaterToday();

      await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ tab: expect.objectContaining({ id: 2 }) }),
        expect.any(Function)
      );
    });

    it('closes the popup when some snoozes succeed and others fail', async () => {
      const close = vi.spyOn(window, 'close').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, url: 'https://ok.example.com', title: 'OK', index: 0 },
        { id: 2, url: 'https://fail.example.com', title: 'Fail', index: 1 },
      ]);
      (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(
        (msg: { tab?: { id?: number } }, callback?: (response: unknown) => void) =>
          callback?.(msg.tab?.id === 2 ? { error: 'boom' } : undefined)
      );

      await clickLaterToday();

      await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
      expect(global.chrome.runtime.sendMessage).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('repeated snooze input', () => {
    async function renderWithShortcut() {
      mockStoredSettings({ shortcuts: { tomorrow: ['X'] } });
      render(<Popup />);
      await screen.findByText('X');
    }

    const snoozeCalls = () =>
      (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mock.calls.filter(
        ([msg]) => (msg as { action?: string }).action === 'snooze'
      );

    async function flush() {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }

    it('sends one snooze per tab when the shortcut is pressed twice in a row', async () => {
      vi.spyOn(window, 'close').mockImplementation(() => {});
      // The service worker has not answered yet, so the first snooze is still in flight.
      (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(() => {});
      await renderWithShortcut();

      fireEvent.keyDown(window, { key: 'x' });
      fireEvent.keyDown(window, { key: 'x' });
      await waitFor(() => expect(snoozeCalls()).toHaveLength(1));
      fireEvent.keyDown(window, { key: 'x' });
      await flush();

      expect(snoozeCalls()).toHaveLength(1);
    });

    it('lets the user retry after a snooze fails', async () => {
      vi.spyOn(window, 'close').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(
        (_msg: unknown, callback?: (response: unknown) => void) => callback?.({ error: 'boom' })
      );
      await renderWithShortcut();

      fireEvent.keyDown(window, { key: 'x' });
      await screen.findByRole('alert');
      fireEvent.keyDown(window, { key: 'x' });

      await waitFor(() => expect(snoozeCalls()).toHaveLength(2));
    });

    it('stops waiting for a snooze the service worker never answers, without resending that tab', async () => {
      vi.spyOn(window, 'close').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      // No callback ever: the worker is stuck and never responds.
      (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(() => {});
      await renderWithShortcut();
      vi.useFakeTimers();
      const press = async () => {
        fireEvent.keyDown(window, { key: 'x' });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
      };
      const sentTabIds = () =>
        snoozeCalls().map(([msg]) => (msg as { tab: { id: number } }).tab.id);
      try {
        await press();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(9_999);
        });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();

        await act(async () => {
          await vi.advanceTimersByTimeAsync(1);
        });
        expect(screen.getByRole('alert')).toHaveTextContent(
          "Not responding. If this tab doesn't close soon, reopen this popup and try again."
        );
        expect(window.close).not.toHaveBeenCalled();

        // The first message may still be stored by a slow worker, so the same
        // tab is not sent again...
        await press();
        expect(sentTabIds()).toEqual([1]);

        // ...but the popup takes input again, so another tab can be snoozed.
        (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
          { id: 2, url: 'https://example.org', title: 'Other' },
        ]);
        await press();
        expect(sentTabIds()).toEqual([1, 2]);
      } finally {
        vi.useRealTimers();
      }
    });

    describe('when the service worker never answers', () => {
      async function timeOut() {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10_000);
        });
      }

      it('words the not-responding message for several tabs', async () => {
        vi.spyOn(window, 'close').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(() => {});
        (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
          { id: 1, url: 'https://example.com', title: 'One' },
          { id: 2, url: 'https://example.org', title: 'Two' },
        ]);
        await renderWithShortcut();
        vi.useFakeTimers();
        try {
          fireEvent.keyDown(window, { key: 'x' });
          await timeOut();

          expect(screen.getByRole('alert')).toHaveTextContent(
            "Not responding. If these tabs don't close soon, reopen this popup and try again."
          );
        } finally {
          vi.useRealTimers();
        }
      });

      it('does not blame an earlier unanswered tab when another tab fails', async () => {
        vi.spyOn(window, 'close').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        // Tab 1 never gets an answer; tab 2 gets an error.
        (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation(
          (msg: { tab?: { id?: number } }, callback?: (response: unknown) => void) => {
            if (msg.tab?.id === 2) callback?.({ error: 'boom' });
          }
        );
        await renderWithShortcut();
        vi.useFakeTimers();
        try {
          fireEvent.keyDown(window, { key: 'x' });
          await timeOut();
          expect(screen.getByRole('alert')).toHaveTextContent('Not responding');

          (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
            { id: 2, url: 'https://example.org', title: 'Other' },
          ]);
          fireEvent.keyDown(window, { key: 'x' });
          await act(async () => {
            await vi.advanceTimersByTimeAsync(0);
          });

          expect(screen.getByRole('alert')).toHaveTextContent(
            "Couldn't snooze this tab. Please try again."
          );
        } finally {
          vi.useRealTimers();
        }
      });
    });
  });

  it('hides This evening after end-day and snoozes picked date with scope', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-05T20:00:00Z'));
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    vi.spyOn(Math, 'random').mockReturnValue(0.123456789);
    vi.spyOn(window, 'close').mockImplementation(() => {});

    // Non-default start time, so the picked date proves the stored value is used.
    mockStoredSettings({ 'start-day': '9:00 AM', 'end-day': '6:00 PM', timezone: 'UTC' });

    render(<Popup />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.queryByText('This evening')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Window'));
    fireEvent.click(screen.getByText('Pick Date'));
    fireEvent.click(screen.getByText('Mock Calendar'));

    const expectedTime = Date.UTC(2024, 1, 1, 9);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'snooze',
        popTime: expectedTime,
        groupId: expect.stringMatching(/^1700000000000-/),
      }),
      expect.any(Function)
    );

    vi.useRealTimers();
  });
  describe('picking a date', () => {
    // Picking a day snoozes until start-day (8 AM UTC here) on it, so only days whose
    // start-day is still ahead may be offered or accepted.
    async function openCalendarAt(now: Date) {
      vi.spyOn(Date, 'now').mockReturnValue(now.getTime());
      (global.chrome.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, url: 'https://example.com', title: 'Example', index: 0 },
      ]);
      render(<Popup />);
      await act(async () => {});
      fireEvent.click(screen.getByText('Pick Date'));
      await screen.findByText('Mock Calendar');
    }

    it('offers today before start-day but never earlier days', async () => {
      await openCalendarAt(new Date(Date.UTC(2024, 0, 10, 7, 0)));
      const isDisabled = calendarState.disabled!;

      expect(isDisabled(new Date(2024, 0, 9))).toBe(true);
      expect(isDisabled(new Date(2024, 0, 10))).toBe(false);
      expect(isDisabled(new Date(2024, 0, 11))).toBe(false);
    });

    it('stops offering today once start-day has passed', async () => {
      await openCalendarAt(new Date(Date.UTC(2024, 0, 10, 8, 0)));
      const isDisabled = calendarState.disabled!;

      expect(isDisabled(new Date(2024, 0, 10))).toBe(true);
      expect(isDisabled(new Date(2024, 0, 11))).toBe(false);
    });

    it('snoozes a picked day until start-day including its minutes', async () => {
      vi.spyOn(window, 'close').mockImplementation(() => {});
      mockStoredSettings({ 'start-day': '8:30 AM', timezone: 'UTC' });
      await openCalendarAt(new Date(Date.UTC(2024, 0, 10, 8, 15)));

      // 8:15 is before today's 8:30, so today can still be picked.
      expect(calendarState.disabled!(new Date(2024, 0, 10))).toBe(false);

      calendarState.pick = new Date(2024, 0, 11);
      fireEvent.click(screen.getByText('Mock Calendar'));

      await waitFor(() => {
        expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'snooze',
            popTime: Date.UTC(2024, 0, 11, 8, 30),
          }),
          expect.any(Function)
        );
      });
    });

    it('opens on next month when no day is left in this one', async () => {
      // Otherwise the calendar has no day to focus, and keyboard use breaks.
      await openCalendarAt(new Date(Date.UTC(2024, 0, 31, 9, 0)));

      expect(calendarState.defaultMonth?.getFullYear()).toBe(2024);
      expect(calendarState.defaultMonth?.getMonth()).toBe(1);
    });

    it('does not snooze when a past day is chosen anyway', async () => {
      // e.g. the popup stayed open across start-day after the calendar rendered.
      await openCalendarAt(new Date(Date.UTC(2024, 0, 10, 9, 0)));
      calendarState.pick = new Date(2024, 0, 10);

      fireEvent.click(screen.getByText('Mock Calendar'));
      await act(async () => {});

      expect(global.chrome.runtime.sendMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: 'snooze' }),
        expect.anything()
      );
    });

    const sentSnoozes = () => (global.chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mock.calls
      .map(([message]) => message as Record<string, unknown>)
      .filter((message) => message.action === 'snooze');

    async function pickWithRepeat(choice: string | null, day: Date) {
      if (choice) fireEvent.change(screen.getByLabelText('Repeat'), { target: { value: choice } });
      calendarState.pick = day;
      fireEvent.click(screen.getByText('Mock Calendar'));
      await waitFor(() => expect(sentSnoozes()).toHaveLength(1));
      return sentSnoozes()[0];
    }

    describe('with a repeat', () => {
      beforeEach(() => {
        vi.spyOn(window, 'close').mockImplementation(() => {});
        mockStoredSettings({ 'start-day': '8:00 AM', timezone: OTHER_TZ });
      });
      // Wednesday 2024-01-10, noon in the settings zone
      const openWednesday = () => openCalendarAt(new Date(wallTimeToInstant(2024, 1, 10, 720, OTHER_TZ)));

      it('sends no repeat by default', async () => {
        await openWednesday();
        const sent = await pickWithRepeat(null, new Date(2024, 0, 11));
        expect(sent).not.toHaveProperty('repeat');
        expect(sent.popTime).toBe(wallTimeToInstant(2024, 1, 11, 480, OTHER_TZ));
      });

      it('"Every weekday" with a Saturday picked starts on the following Monday', async () => {
        await openWednesday();
        const sent = await pickWithRepeat('weekdays', new Date(2024, 0, 13));
        expect(sent.repeat).toEqual({ days: [1, 2, 3, 4, 5], minute: 480 });
        expect(sent.popTime).toBe(wallTimeToInstant(2024, 1, 15, 480, OTHER_TZ));
      });

      it('"Every week" repeats on the picked weekday from the picked day', async () => {
        await openWednesday();
        const sent = await pickWithRepeat('weekly', new Date(2024, 0, 17));
        expect(sent.repeat).toEqual({ days: [3], minute: 480 });
        expect(sent.popTime).toBe(wallTimeToInstant(2024, 1, 17, 480, OTHER_TZ));
      });

      it('starts at "Don\'t repeat" each time the calendar opens', async () => {
        await openWednesday();
        fireEvent.change(screen.getByLabelText('Repeat'), { target: { value: 'daily' } });
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByText('Mock Calendar')).not.toBeInTheDocument());

        fireEvent.click(screen.getByText('Pick Date'));
        await screen.findByText('Mock Calendar');
        expect(screen.getByLabelText('Repeat')).toHaveValue('none');
        expect(screen.getByRole('option', { name: "Don't repeat" })).toHaveProperty('selected', true);
        const sent = await pickWithRepeat(null, new Date(2024, 0, 11));
        expect(sent).not.toHaveProperty('repeat');
      });

      it('"Every day" repeats on all seven days', async () => {
        await openWednesday();
        const sent = await pickWithRepeat('daily', new Date(2024, 0, 11));
        expect(sent.repeat).toEqual({ days: [0, 1, 2, 3, 4, 5, 6], minute: 480 });
        expect(sent.popTime).toBe(wallTimeToInstant(2024, 1, 11, 480, OTHER_TZ));
      });
    });

    describe('startDayOn uses the settings zone only', () => {
      // 2:30 AM does not exist in New York on 2026-03-08 (the clocks jump 2:00 -> 3:00);
      // the pick time is 3:30 EDT on every host. Now is 3:00 EDT, so the day is still open.
      const NOW_NY = Date.UTC(2026, 2, 8, 7, 0);
      beforeEach(() => {
        vi.spyOn(window, 'close').mockImplementation(() => {});
        mockStoredSettings({ 'start-day': '2:30 AM', timezone: 'America/New_York' });
      });

      it.each([[null], ['daily']])('offers March 8 and sends 07:30Z (repeat: %s)', async (choice) => {
        await openCalendarAt(new Date(NOW_NY));
        expect(calendarState.disabled!(new Date(2026, 2, 8))).toBe(false);
        const sent = await pickWithRepeat(choice, new Date(2026, 2, 8));
        expect(sent.popTime).toBe(Date.UTC(2026, 2, 8, 7, 30));
      });
    });

    describe('in a timezone other than the system one', () => {
      beforeEach(() => {
        mockStoredSettings({ 'start-day': '8:00 AM', timezone: OTHER_TZ });
      });

      it('marks today and offers days by the date in that timezone', async () => {
        // 1 AM Jan 10 there, before start-day; the system clock reads another time of day.
        await openCalendarAt(fromZonedTime(new Date(2024, 0, 10, 1, 0), OTHER_TZ));
        const isDisabled = calendarState.disabled!;

        expect(calendarState.today).toEqual(new Date(2024, 0, 10));
        expect(isDisabled(new Date(2024, 0, 9))).toBe(true);
        expect(isDisabled(new Date(2024, 0, 10))).toBe(false);
      });

      it('snoozes a picked day until start-day in that timezone', async () => {
        vi.spyOn(window, 'close').mockImplementation(() => {});
        await openCalendarAt(fromZonedTime(new Date(2024, 0, 10, 12, 0), OTHER_TZ));
        calendarState.pick = new Date(2024, 0, 20);

        fireEvent.click(screen.getByText('Mock Calendar'));

        await waitFor(() => {
          expect(global.chrome.runtime.sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({
              action: 'snooze',
              popTime: fromZonedTime(new Date(2024, 0, 20, 8, 0), OTHER_TZ).getTime(),
            }),
            expect.any(Function)
          );
        });
      });
    });
  });

  describe('accessibility', () => {
    it('closes the calendar on a backdrop click without snoozing', async () => {
      const user = userEvent.setup();
      vi.spyOn(window, 'close').mockImplementation(() => {});
      render(<Popup />);
      await screen.findByText('Later today');

      await user.click(screen.getByRole('button', { name: /Pick Date/ }));
      await screen.findByRole('dialog', { name: 'Pick a date' });
      const backdrop = document.querySelector<HTMLElement>('.fixed.inset-0[data-state="open"]')!;
      await user.click(backdrop);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(global.chrome.tabs.query).not.toHaveBeenCalled();
      expect(window.close).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByRole('button', { name: /Pick Date/ })).toHaveFocus());
    });

    it('closes the calendar with its Cancel button without snoozing', async () => {
      const user = userEvent.setup();
      vi.spyOn(window, 'close').mockImplementation(() => {});
      render(<Popup />);
      await screen.findByText('Later today');

      await user.click(screen.getByRole('button', { name: /Pick Date/ }));
      const dialog = await screen.findByRole('dialog', { name: 'Pick a date' });
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(global.chrome.tabs.query).not.toHaveBeenCalled();
      expect(window.close).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByRole('button', { name: /Pick Date/ })).toHaveFocus());
    });

    it('names the icon-only header buttons', async () => {
      render(<Popup />);
      await screen.findByText('Later today');
      fireEvent.click(screen.getByRole('button', { name: 'Snoozed tabs' }));
      await waitFor(() => expect(global.chrome.tabs.create).toHaveBeenCalled());
      expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    });

    it('opens the calendar as a dialog that keeps focus and closes on Escape without closing the popup', async () => {
      const user = userEvent.setup();
      vi.spyOn(window, 'close').mockImplementation(() => {});
      render(<Popup />);
      await screen.findByText('Later today');

      const pickDate = screen.getByRole('button', { name: /Pick Date/ });
      await user.click(pickDate);
      const dialog = await screen.findByRole('dialog', { name: 'Pick a date' });
      expect(dialog).toContainElement(screen.getByText('Mock Calendar'));
      // No corner X: it would sit on the calendar's next-month button.
      expect(within(dialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();

      // Focus trap: Tab wraps at both ends instead of reaching the options behind it.
      const first = within(dialog).getByLabelText('Repeat');
      const last = within(dialog).getByRole('button', { name: 'Cancel' });
      last.focus();
      await user.tab();
      expect(first).toHaveFocus();
      await user.tab({ shift: true });
      expect(last).toHaveFocus();

      // Escape must not reach window, where the popup closes itself on Escape. In a real
      // browser React re-renders between listeners, so the hook's isCalendarOpen guard
      // can already read false by then; jsdom can't show that race, so check the event.
      const windowKeys = vi.fn();
      window.addEventListener('keydown', windowKeys);
      await user.keyboard('{Escape}');
      window.removeEventListener('keydown', windowKeys);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(windowKeys).not.toHaveBeenCalled();
      expect(window.close).not.toHaveBeenCalled();
      // Focus goes back to where it was, so keyboard users don't land on <body>.
      await waitFor(() => expect(pickDate).toHaveFocus());
    });

    it('reaches the repeat choice with Tab, and Escape there closes only the calendar', async () => {
      const user = userEvent.setup();
      vi.spyOn(window, 'close').mockImplementation(() => {});
      render(<Popup />);
      await screen.findByText('Later today');

      await user.click(screen.getByRole('button', { name: /Pick Date/ }));
      const dialog = await screen.findByRole('dialog', { name: 'Pick a date' });
      within(dialog).getByRole('button', { name: 'Cancel' }).focus();
      await user.tab();
      expect(within(dialog).getByLabelText('Repeat')).toHaveFocus();

      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(window.close).not.toHaveBeenCalled();
    });
  });
});
