import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { Calendar } from './calendar';

describe('Calendar', () => {
  it('renders dropdown layout with custom classes and handles month changes', () => {
    const onMonthChange = vi.fn();
    const { container } = render(
      <Calendar
        mode="single"
        month={new Date(2024, 0, 1)}
        captionLayout="dropdown"
        startMonth={new Date(2024, 0)}
        endMonth={new Date(2025, 11)}
        onMonthChange={onMonthChange}
        className="test-calendar"
        classNames={{ nav: 'custom-nav' }}
      />
    );

    expect(container.querySelector('.test-calendar')).toBeInTheDocument();

    const comboboxes = screen.getAllByRole('combobox');
    expect(comboboxes.length).toBeGreaterThan(0);

    const monthSelect = comboboxes[0] as HTMLSelectElement;
    const optionValues = Array.from(monthSelect.options).map((o) => o.value);
    const nextValue = optionValues.find((value) => value !== monthSelect.value);

    fireEvent.change(monthSelect, { target: { value: nextValue } });
    expect(onMonthChange).toHaveBeenCalledWith(expect.any(Date));
    expect((onMonthChange.mock.calls[0][0] as Date).getMonth()).toBe(Number(nextValue));

    expect(screen.getAllByText(/January/i).length).toBeGreaterThan(0);
  });

  // The popup redraws each minute, re-rendering an open calendar
  it('keeps a focused month select, node and focus, across a re-render', () => {
    const calendar = () => (
      <Calendar mode="single" captionLayout="dropdown" startMonth={new Date(2026, 0)} endMonth={new Date(2030, 11)} defaultMonth={new Date(2026, 0, 1)} />
    );
    const { container, rerender } = render(calendar());
    const select = container.querySelector('select')!;
    select.focus();

    rerender(calendar());

    expect(container.querySelector('select')).toBe(select);
    expect(select).toHaveFocus();
  });
});
