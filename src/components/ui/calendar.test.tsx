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

  // Day looks are checked by class, as jsdom has no Tailwind; each is the old v8 look.
  const cell = (container: HTMLElement, iso: string) =>
    container.querySelector<HTMLElement>(`td[data-day="${iso}"]`)!;

  // A calendar left open across start-day disables the focused today. v10 gives that button
  // aria-disabled, not disabled, so a :disabled style would leave it looking pickable.
  it('shows a focused day as disabled once it is disabled', () => {
    const calendar = (disabled?: (day: Date) => boolean) => (
      <Calendar mode="single" month={new Date(2024, 0)} today={new Date(2024, 0, 10)} autoFocus disabled={disabled} />
    );
    const { container, rerender } = render(calendar());
    const button = cell(container, '2024-01-10').querySelector('button')!;
    expect(button).toHaveFocus();

    rerender(calendar((day) => day.getDate() === 10 && day.getMonth() === 0));

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveClass('opacity-50', 'text-muted-foreground', 'pointer-events-none');
    expect(button).not.toHaveClass('text-accent-foreground');
  });

  // v10 hides outside days beyond startMonth/endMonth; v8 showed them as disabled days.
  it.each([
    ['first', new Date(2026, 0), '2025-12-29', '29'],
    ['last', new Date(2026, 11), '2027-01-03', '3'],
  ])('shows outside days beyond the %s month as disabled days', (_, month, iso, text) => {
    const { container } = render(
      <Calendar mode="single" month={month} startMonth={new Date(2026, 0)} endMonth={new Date(2026, 11)} weekStartsOn={1} />
    );
    const button = cell(container, iso).querySelector('button')!;
    expect(button).toHaveTextContent(text);
    expect(button).toBeDisabled();
    expect(button).toHaveClass('opacity-50', 'text-muted-foreground');
  });

  it('keeps a day hidden on purpose empty, even beyond the first month', () => {
    const { container } = render(
      <Calendar mode="single" month={new Date(2026, 0)} startMonth={new Date(2026, 0)} weekStartsOn={1}
        hidden={new Date(2025, 11, 29)} />
    );
    expect(cell(container, '2025-12-29')).toBeEmptyDOMElement();
    expect(cell(container, '2025-12-30')).toHaveTextContent('30');
  });

  // A failed Pick Date snooze keeps the popup open with the date selected, so it shows on reopening.
  it('mutes a selected outside day', () => {
    const { container } = render(
      <Calendar mode="single" month={new Date(2024, 0)} selected={new Date(2024, 1, 1)} weekStartsOn={1} />
    );
    const button = cell(container, '2024-02-01').querySelector('button')!;
    expect(button).toHaveClass('bg-accent/50', 'text-muted-foreground', 'opacity-30');
    expect(button).not.toHaveClass('bg-primary');
  });
});
