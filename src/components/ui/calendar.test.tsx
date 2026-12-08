import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Calendar } from './calendar';

describe('Calendar', () => {
  // The popup redraws each minute, re-rendering an open calendar
  it('keeps a focused month select, node and focus, across a re-render', () => {
    const calendar = () => (
      <Calendar mode="single" captionLayout="dropdown-buttons" fromYear={2026} toYear={2030} defaultMonth={new Date(2026, 0, 1)} />
    );
    const { container, rerender } = render(calendar());
    const select = container.querySelector('select')!;
    select.focus();

    rerender(calendar());

    expect(container.querySelector('select')).toBe(select);
    expect(select).toHaveFocus();
  });
});
