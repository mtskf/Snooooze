import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SnoozedList from './SnoozedList';
import { describe, it, expect, vi } from 'vitest';
import { fromZonedTime } from 'date-fns-tz';
import { OTHER_TZ } from '../test/timezones';
import { getColorScheme } from '../utils/snoozeOptions';
import { formatDay, formatTime } from '../utils/formatUtils';

describe('SnoozedList', () => {
  const mockPopTime = 1704100000000;
  const mockDate = new Date(mockPopTime);

  // dayGroups format (output of selectSnoozedItemsByDay)
  const mockDayGroups = [
    {
      key: mockDate.toDateString(),
      date: new Date(mockDate.getFullYear(), mockDate.getMonth(), mockDate.getDate()),
      displayItems: [
        {
          type: 'tab' as const,
          data: {
            id: 'tab-1',
            url: 'https://example.com',
            title: 'Example Tab',
            favicon: '',
            creationTime: 123,
            popTime: mockPopTime,
          },
        },
      ],
    },
  ];

  it('shows snooze times in the given timezone, not the system one', () => {
    const popTime = fromZonedTime(new Date(2024, 0, 15, 9, 5), OTHER_TZ).getTime();
    const dayGroups = [
      {
        ...mockDayGroups[0],
        displayItems: [{ type: 'tab' as const, data: { ...mockDayGroups[0].displayItems[0].data, popTime } }],
      },
    ];

    render(<SnoozedList timezone={OTHER_TZ} dayGroups={dayGroups} />);

    expect(screen.getByText(/^9:05\s*AM$/i)).toBeInTheDocument();
  });

  // Only guards that the hover colour follows the palette; whether Tailwind generates it needs a build
  it.each(['vivid', 'heatmap'] as const)('uses the %s delete colour on delete button hover', (appearance) => {
    render(<SnoozedList timezone="UTC" dayGroups={mockDayGroups} onClearTab={vi.fn()} appearance={appearance} />);
    expect(screen.getByRole('button')).toHaveClass(`hover:${getColorScheme(appearance).delete}`);
  });

  // Appearance comes from storage unvalidated, like the palette it picks
  it.each<unknown>([['vivid'], { toString: null }, 'constructor'])('uses the default delete hover for a stored %j', (appearance) => {
    render(<SnoozedList timezone="UTC" dayGroups={mockDayGroups} onClearTab={vi.fn()} appearance={appearance as 'vivid'} />);
    expect(screen.getByRole('button')).toHaveClass('hover:text-destructive');
  });

  it('renders snoozed items correctly', () => {
    render(<SnoozedList timezone="UTC" dayGroups={mockDayGroups} />);
    expect(screen.getByText('Example Tab')).toBeInTheDocument();
    expect(screen.getByText('example.com')).toBeInTheDocument();
  });

  it('calls onClearTab when delete button is clicked', () => {
    const handleClearTab = vi.fn();
    render(<SnoozedList timezone="UTC" dayGroups={mockDayGroups} onClearTab={handleClearTab} />);

    const buttons = screen.getAllByRole('button');
    const deleteBtn = buttons[0];

    fireEvent.click(deleteBtn);

    expect(handleClearTab).toHaveBeenCalledTimes(1);
    expect(handleClearTab).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Example Tab',
      })
    );
  });

  it('renders "No snoozed tabs" when empty', () => {
    render(<SnoozedList timezone="UTC" dayGroups={[]} />);
    expect(screen.getByText('No snoozed tabs.')).toBeInTheDocument();
  });

  it('renders the given empty node instead of the default when there are no days', () => {
    render(<SnoozedList timezone="UTC" dayGroups={[]} empty={<p>Nothing here</p>} />);
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    expect(screen.queryByText('No snoozed tabs.')).not.toBeInTheDocument();
  });

  it('counts every tab of the day in its heading, including tabs inside window groups', () => {
    const tab = mockDayGroups[0].displayItems[0].data;
    const dayGroups = [
      {
        ...mockDayGroups[0],
        displayItems: [
          mockDayGroups[0].displayItems[0],
          {
            type: 'group' as const,
            groupId: 'g1',
            popTime: mockPopTime,
            groupItems: [
              { ...tab, id: 'g-1', groupId: 'g1' },
              { ...tab, id: 'g-2', groupId: 'g1' },
            ],
          },
        ],
      },
    ];

    render(<SnoozedList timezone="UTC" dayGroups={dayGroups} />);

    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(/· 3$/);
  });

  it('renders "No snoozed tabs" when dayGroups is undefined', () => {
    render(<SnoozedList timezone="UTC" dayGroups={undefined} />);
    expect(screen.getByText('No snoozed tabs.')).toBeInTheDocument();
  });

  it('renders grouped window tabs and handles restore/clear actions', () => {
    const onRestoreGroup = vi.fn();
    const onClearGroup = vi.fn();
    const onClearTab = vi.fn();

    const groupedDayGroups = [
      {
        key: mockDate.toDateString(),
        date: new Date(mockDate.getFullYear(), mockDate.getMonth(), mockDate.getDate()),
        displayItems: [
          {
            type: 'group' as const,
            groupId: 'g1',
            popTime: mockPopTime,
            groupItems: [
              {
                id: 'tab-1',
                url: 'https://example.com',
                title: 'Grouped Tab A',
                favicon: '',
                creationTime: 123,
                popTime: mockPopTime,
                groupId: 'g1',
              },
              {
                id: 'tab-2',
                url: 'https://example.com/b',
                title: 'Grouped Tab B',
                favicon: '',
                creationTime: 124,
                popTime: mockPopTime,
                groupId: 'g1',
              },
            ],
          },
        ],
      },
    ];

    render(
      <SnoozedList timezone="UTC"
        dayGroups={groupedDayGroups}
        onRestoreGroup={onRestoreGroup}
        onClearGroup={onClearGroup}
        onClearTab={onClearTab}
      />
    );

    const groupHeader = screen.getByText('Window Group');
    fireEvent.click(groupHeader);
    expect(onRestoreGroup).toHaveBeenCalledWith('g1');

    const buttons = screen.getAllByRole('button');
    const clearGroupButton = buttons.find((btn) =>
      btn.className.includes('h-8 w-8')
    );
    expect(clearGroupButton).toBeTruthy();
    fireEvent.click(clearGroupButton!);
    expect(onClearGroup).toHaveBeenCalledWith('g1', expect.arrayContaining([
      expect.objectContaining({ title: 'Grouped Tab A' }),
      expect.objectContaining({ title: 'Grouped Tab B' }),
    ]));

    fireEvent.click(screen.getByText('Grouped Tab A'));
    expect(onClearTab).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Grouped Tab A' })
    );
  });

  it('shows Unknown when tab URL is invalid', () => {
    const invalidDayGroups = [
      {
        key: mockDate.toDateString(),
        date: new Date(mockDate.getFullYear(), mockDate.getMonth(), mockDate.getDate()),
        displayItems: [
          {
            type: 'tab' as const,
            data: {
              id: 'tab-1',
              url: 'not a url',
              title: 'Broken Tab',
              favicon: '',
              creationTime: 123,
              popTime: mockPopTime,
            },
          },
        ],
      },
    ];

    render(<SnoozedList timezone="UTC" dayGroups={invalidDayGroups} />);
    expect(screen.getByText('Unknown')).toBeInTheDocument();
  });

  it('shows fallback icon when favicon is missing', () => {
    const dayGroupsWithoutFavicon = [
      {
        key: mockDate.toDateString(),
        date: new Date(mockDate.getFullYear(), mockDate.getMonth(), mockDate.getDate()),
        displayItems: [
          {
            type: 'tab' as const,
            data: {
              id: 'tab-1',
              url: 'https://example.com',
              title: 'Tab Without Favicon',
              favicon: null,
              creationTime: 123,
              popTime: mockPopTime,
            },
          },
        ],
      },
    ];

    const { container } = render(<SnoozedList timezone="UTC" dayGroups={dayGroupsWithoutFavicon} />);
    // Should render Globe icon as fallback (lucide-react icons use svg)
    const globeIcon = container.querySelector('svg.lucide-globe');
    expect(globeIcon).toBeInTheDocument();
    // Should NOT render an img element
    const img = container.querySelector('img');
    expect(img).not.toBeInTheDocument();
  });

  it('shows favicon when available', () => {
    const dayGroupsWithFavicon = [
      {
        key: mockDate.toDateString(),
        date: new Date(mockDate.getFullYear(), mockDate.getMonth(), mockDate.getDate()),
        displayItems: [
          {
            type: 'tab' as const,
            data: {
              id: 'tab-1',
              url: 'https://example.com',
              title: 'Tab With Favicon',
              favicon: 'https://example.com/favicon.ico',
              creationTime: 123,
              popTime: mockPopTime,
            },
          },
        ],
      },
    ];

    const { container } = render(<SnoozedList timezone="UTC" dayGroups={dayGroupsWithFavicon} />);
    const img = container.querySelector('img');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', 'https://example.com/favicon.ico');
  });

  it('shows fallback icon when favicon fails to load', () => {
    const dayGroupsWithBrokenFavicon = [
      {
        key: mockDate.toDateString(),
        date: new Date(mockDate.getFullYear(), mockDate.getMonth(), mockDate.getDate()),
        displayItems: [
          {
            type: 'tab' as const,
            data: {
              id: 'tab-1',
              url: 'https://example.com',
              title: 'Tab With Broken Favicon',
              favicon: 'https://example.com/broken.ico',
              creationTime: 123,
              popTime: mockPopTime,
            },
          },
        ],
      },
    ];

    const { container } = render(<SnoozedList timezone="UTC" dayGroups={dayGroupsWithBrokenFavicon} />);
    const img = container.querySelector('img');
    expect(img).toBeInTheDocument();

    // Trigger error event
    fireEvent.error(img!);

    // After error, should show fallback icon instead of img
    const globeIcon = container.querySelector('svg.lucide-globe');
    expect(globeIcon).toBeInTheDocument();
    expect(container.querySelector('img')).not.toBeInTheDocument();
  });

  it('resets error state when favicon src changes', () => {
    const createDayGroups = (favicon: string) => [
      {
        key: mockDate.toDateString(),
        date: new Date(mockDate.getFullYear(), mockDate.getMonth(), mockDate.getDate()),
        displayItems: [
          {
            type: 'tab' as const,
            data: {
              id: 'tab-1',
              url: 'https://example.com',
              title: 'Tab With Favicon',
              favicon,
              creationTime: 123,
              popTime: mockPopTime,
            },
          },
        ],
      },
    ];

    const { container, rerender } = render(
      <SnoozedList timezone="UTC" dayGroups={createDayGroups('https://example.com/broken.ico')} />
    );

    // Initial img renders
    const img = container.querySelector('img');
    expect(img).toBeInTheDocument();

    // Trigger error
    fireEvent.error(img!);

    // Should show fallback
    expect(container.querySelector('svg.lucide-globe')).toBeInTheDocument();
    expect(container.querySelector('img')).not.toBeInTheDocument();

    // Rerender with new favicon src
    rerender(<SnoozedList timezone="UTC" dayGroups={createDayGroups('https://example.com/new-favicon.ico')} />);

    // Error state should be reset, img should render again
    const newImg = container.querySelector('img');
    expect(newImg).toBeInTheDocument();
    expect(newImg).toHaveAttribute('src', 'https://example.com/new-favicon.ico');
    expect(container.querySelector('svg.lucide-globe')).not.toBeInTheDocument();
  });

  describe('accessibility', () => {
    const groupTab = (id: string, title: string) => ({
      id, url: `https://example.com/${id}`, title, favicon: '',
      creationTime: 1, popTime: mockPopTime, groupId: 'g1',
    });
    const groupDayGroups = [{
      key: mockDate.toDateString(),
      date: new Date(mockDate.getFullYear(), mockDate.getMonth(), mockDate.getDate()),
      displayItems: [{
        type: 'group' as const, groupId: 'g1', popTime: mockPopTime,
        groupItems: [groupTab('a', 'Grouped Tab A'), groupTab('b', 'Grouped Tab B')],
      }],
    }];

    it('names each delete button after what it deletes', () => {
      render(<SnoozedList timezone="UTC" dayGroups={mockDayGroups} onClearTab={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Delete Example Tab' })).toBeInTheDocument();
    });

    it('names untitled tabs by their URL, standalone and grouped', () => {
      // title is optional in storage; blank counts as missing
      const { title: _omitted, ...noTitle } = { ...groupTab('none', 'x'), groupId: undefined };
      const blank = { ...groupTab('blank', '   '), groupId: undefined };
      render(
        <SnoozedList
          timezone="UTC"
          dayGroups={[{
            ...groupDayGroups[0],
            displayItems: [
              { type: 'tab' as const, data: noTitle },
              { type: 'tab' as const, data: blank },
              { type: 'group' as const, groupId: 'g1', popTime: mockPopTime, groupItems: [groupTab('grouped', '')] },
            ],
          }]}
          onClearTab={vi.fn()}
        />
      );
      expect(screen.getByRole('button', { name: 'Delete https://example.com/none' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Delete https://example.com/blank' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Delete https://example.com/grouped' })).toBeInTheDocument();
      // The row links fall back the same way, standalone and grouped
      for (const id of ['none', 'blank', 'grouped']) {
        expect(screen.getByRole('link', { name: `https://example.com/${id}` })).toBeInTheDocument();
      }
    });

    it('restores a window group from the keyboard', async () => {
      const user = userEvent.setup();
      const onRestoreGroup = vi.fn();
      render(<SnoozedList timezone="UTC" dayGroups={groupDayGroups} onRestoreGroup={onRestoreGroup} onClearGroup={vi.fn()} />);

      await user.tab();
      expect(screen.getByRole('button', { name: /^Restore Window Group, / })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(onRestoreGroup).toHaveBeenCalledTimes(1);
      expect(onRestoreGroup).toHaveBeenCalledWith('g1');
    });

    it('names each group\'s buttons by its number, so look-alike groups differ, and acts on that group only', async () => {
      const user = userEvent.setup();
      const onRestoreGroup = vi.fn();
      const onClearGroup = vi.fn();
      // Two windows sent to the same instant, each showing the same tab (e.g. a search left only it)
      const day = new Date(Date.UTC(2024, 0, 10, 12));
      const popTime = Date.UTC(2024, 0, 10, 9, 30);
      const group = (groupId: string) => ({
        type: 'group' as const, groupId, popTime,
        groupItems: [{ ...groupTab(`${groupId}-inbox`, 'Inbox'), groupId, popTime }],
      });
      render(
        <SnoozedList
          timezone="UTC"
          dayGroups={[{ key: 'd', date: day, displayItems: [group('g1'), group('g2')] }]}
          groups={new Map([['g1', { ids: ['a', 'b'], number: 1, repeat: null }], ['g2', { ids: ['c', 'd'], number: 2, repeat: null }]])}
          onRestoreGroup={onRestoreGroup}
          onClearGroup={onClearGroup}
        />
      );
      // Expected text from the same formatters, so the test holds in any host locale and zone
      const when = `${formatDay(day, 'UTC')}, ${formatTime(popTime, 'UTC')}`;

      expect(screen.getByText('Window Group 2')).toBeInTheDocument();
      screen.getByRole('button', { name: `Restore Window Group 2, 2 tabs, ${when}` }).focus();
      await user.keyboard('{Enter}');
      expect(onRestoreGroup).toHaveBeenCalledWith('g2');

      expect(screen.getByRole('button', { name: `Delete Window Group 1, 2 tabs, ${when}` })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: `Delete Window Group 2, 2 tabs, ${when}` }));
      expect(onClearGroup).toHaveBeenCalledTimes(1);
      expect(onClearGroup).toHaveBeenCalledWith('g2', expect.any(Array));
      expect(onRestoreGroup).toHaveBeenCalledTimes(1); // Delete doesn't also restore
    });

    it('names the delete button by URL when a stored title is not a string', () => {
      // getStorageV2 doesn't retype items, and validateTabEntry accepts a numeric title
      const numeric = { ...groupTab('num', 'x'), title: 42 as unknown as string, groupId: undefined };
      render(
        <SnoozedList
          timezone="UTC"
          dayGroups={[{ ...groupDayGroups[0], displayItems: [{ type: 'tab' as const, data: numeric }] }]}
          onClearTab={vi.fn()}
        />
      );
      expect(screen.getByRole('button', { name: 'Delete https://example.com/num' })).toBeInTheDocument();
    });

    it('shows a grouped tab delete button when it has keyboard focus', () => {
      render(<SnoozedList timezone="UTC" dayGroups={groupDayGroups} onClearTab={vi.fn()} />);
      // Hidden until hover, so keyboard users would tab onto an invisible button
      expect(screen.getByRole('button', { name: 'Delete Grouped Tab A' })).toHaveClass('focus-visible:opacity-100');
    });
  });

  describe('repeating snoozes', () => {
    const weekdays = { days: [1, 2, 3, 4, 5], minute: 540 };
    const repeatingTab = { ...mockDayGroups[0].displayItems[0].data, repeat: weekdays };
    const tabDays = [{ ...mockDayGroups[0], displayItems: [{ type: 'tab' as const, data: repeatingTab }] }];
    const groupDays = (label: string | null) => ({
      dayGroups: [{
        ...mockDayGroups[0],
        displayItems: [{
          type: 'group' as const, groupId: 'g1', popTime: mockPopTime,
          groupItems: [{ ...repeatingTab, id: 'a', groupId: 'g1' }],
        }],
      }],
      groups: new Map([['g1', { ids: ['a', 'b'], number: 1, repeat: label }]]),
    });

    it('shows the rule on a repeating tab and stops it by id', () => {
      const onStopRepeating = vi.fn();
      render(<SnoozedList timezone="UTC" dayGroups={tabDays} onStopRepeating={onStopRepeating} />);

      expect(screen.getByText('Every weekday')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Stop repeating Example Tab' }));
      expect(onStopRepeating).toHaveBeenCalledWith(['tab-1']);
    });

    it('shows no rule or Stop repeating on a one-shot tab', () => {
      render(<SnoozedList timezone="UTC" dayGroups={mockDayGroups} onStopRepeating={vi.fn()} />);
      expect(screen.queryByText(/^Every /)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Stop repeating/ })).not.toBeInTheDocument();
    });

    it('shows the group label on its header and stops every stored member, not the rows inside', () => {
      const onStopRepeating = vi.fn();
      render(<SnoozedList timezone="UTC" {...groupDays('Some tabs repeat')} onStopRepeating={onStopRepeating} />);

      expect(screen.getByText('Some tabs repeat')).toBeInTheDocument();
      const stops = screen.getAllByRole('button', { name: /^Stop repeating/ });
      expect(stops).toHaveLength(1);
      expect(stops[0]).toHaveAccessibleName(/^Stop repeating Window Group 1, 2 tabs, /);
      fireEvent.click(stops[0]);
      expect(onStopRepeating).toHaveBeenCalledWith(['a', 'b']);
    });

    it('shows no Stop repeating on a group without a label', () => {
      render(<SnoozedList timezone="UTC" {...groupDays(null)} onStopRepeating={vi.fn()} />);
      expect(screen.queryByRole('button', { name: /^Stop repeating/ })).not.toBeInTheDocument();
    });

    it('opening a repeating tab keeps it snoozed; opening a one-shot still removes it', () => {
      const onClearTab = vi.fn();
      const { unmount } = render(<SnoozedList timezone="UTC" dayGroups={tabDays} onClearTab={onClearTab} />);
      fireEvent.click(screen.getByRole('link', { name: 'Example Tab' }));
      expect(onClearTab).not.toHaveBeenCalled();
      unmount();

      render(<SnoozedList timezone="UTC" dayGroups={mockDayGroups} onClearTab={onClearTab} />);
      fireEvent.click(screen.getByRole('link', { name: 'Example Tab' }));
      expect(onClearTab).toHaveBeenCalledTimes(1);
    });

    it('opening a repeating tab inside a group keeps it snoozed', () => {
      const onClearTab = vi.fn();
      render(<SnoozedList timezone="UTC" {...groupDays('Every weekday')} onClearTab={onClearTab} />);
      fireEvent.click(screen.getByRole('link', { name: 'Example Tab' }));
      expect(onClearTab).not.toHaveBeenCalled();
    });
  });
});
