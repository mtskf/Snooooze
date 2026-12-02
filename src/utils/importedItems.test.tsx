import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import SnoozedList from '../options/SnoozedList';
import { runMigrations } from '../background/schemaVersioning';
import { sanitizeSnoozedTabsV2 } from './validation';
import { filterByQuery, selectSnoozedItemsByDay } from './selectors';

// An imported file is untrusted: optional fields of the wrong type must not reach the page,
// where they crash rendering ({tab.title}) and search (.toLowerCase())
const POP_TIME = 1704100000000;
const BAD_FIELDS = { title: { x: 1 }, favicon: 42, groupId: ['g'], index: 'first', extra: { y: 2 } };

const v2File = {
  version: 2,
  items: { a: { id: 'a', url: 'https://example.com/', creationTime: 1, popTime: POP_TIME, ...BAD_FIELDS } },
  schedule: { [POP_TIME]: ['a'] },
};
const v1File = {
  tabCount: 1,
  [POP_TIME]: [{ id: 'a', url: 'https://example.com/', creationTime: 1, popTime: POP_TIME, ...BAD_FIELDS }],
};

describe('importing items with mistyped optional fields', () => {
  it.each([
    ['V2', async () => v2File],
    ['V1', () => runMigrations(v1File, 1, 2)],
  ])('%s: keeps the tab, drops the bad fields, and the list renders and searches', async (_label, load) => {
    const { items, schedule } = sanitizeSnoozedTabsV2(await load());

    expect({ ...items.a }).toEqual({ id: 'a', url: 'https://example.com/', creationTime: 1, popTime: POP_TIME });

    const data = { version: 2, items, schedule };
    render(<SnoozedList timezone="UTC" dayGroups={selectSnoozedItemsByDay(data, 'UTC')} />);
    expect(screen.getByText('example.com')).toBeInTheDocument();
    expect(Object.keys(filterByQuery(data, 'example').items)).toEqual(['a']);
  });

  it('caps the title length', () => {
    const item = { ...v2File.items.a, title: 'x'.repeat(10_000) };
    const { items } = sanitizeSnoozedTabsV2({ items: { a: item }, schedule: {} });
    expect(items.a.title!.length).toBeLessThan(10_000);
  });

  it('drops an item whose URL is over Chrome\'s 2 MB limit', () => {
    const limit = 2 * 1024 * 1024;
    const withUrlLength = (n: number) => ({ ...v2File.items.a, url: 'https://example.com/'.padEnd(n, 'a') });
    const { items } = sanitizeSnoozedTabsV2({ items: { a: withUrlLength(limit), b: { ...withUrlLength(limit + 1), id: 'b' } }, schedule: {} });
    expect(Object.keys(items)).toEqual(['a']);
  });
});
