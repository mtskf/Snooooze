import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ShortcutEditor from './ShortcutEditor';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toast } from 'sonner';
import { SNOOZE_ACTIONS } from '@/utils/constants';

// Mock dependencies
vi.mock('sonner', () => ({
  toast: {
    warning: vi.fn(),
  }
}));

// Mock constants if needed, but they are likely just objects.
// If SNOOZE_ACTIONS relies on chrome API, we might need to mock it,
// but based on typical patterns it's a static list.
// However, let's verify if SNOOZE_ACTIONS is imported from specific file.
// It is imported from '@/utils/constants'. Assuming it is pure JS/JSON.

describe('ShortcutEditor', () => {
  const mockShortcuts: Record<string, string[]> = {
    'later-today': ['L'],
    'tomorrow': ['T']
  };

  const mockOnUpdate = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('renders correctly', () => {
    render(
      <ShortcutEditor
        shortcuts={mockShortcuts}
        onUpdate={mockOnUpdate}
      />
    );

    // Check if inputs have correct values
    const inputs = screen.getAllByRole('textbox');
    // We expect input for 'later-today' to have 'L'
    // Value check might need specific finding logic if multiple inputs.
    // ShortcutEditor maps SNOOZE_ACTIONS. We need to know the order or label.
    // Let's assume labels are rendered.

    expect(screen.getByText('Later today')).toBeInTheDocument();

    expect(screen.getByDisplayValue('L')).toBeInTheDocument();
    expect(screen.getByDisplayValue('T')).toBeInTheDocument();
  });

  it('updates shortcut on valid input', () => {
    render(<ShortcutEditor shortcuts={mockShortcuts} onUpdate={mockOnUpdate} />);

    // Try to change 'later-today' (L) to 'X'
    const inputL = screen.getByDisplayValue('L');
    fireEvent.change(inputL, { target: { value: 'X' } });

    // Only the changed action: the service worker merges it into the stored shortcuts
    expect(mockOnUpdate).toHaveBeenCalledWith({ 'later-today': ['X'] });
  });

  it('forces uppercase input', () => {
    render(<ShortcutEditor shortcuts={mockShortcuts} onUpdate={mockOnUpdate} />);

    const inputL = screen.getByDisplayValue('L');
    fireEvent.change(inputL, { target: { value: 'x' } });

    // Should be converted to 'X'
    expect(mockOnUpdate).toHaveBeenCalledWith(expect.objectContaining({
        'later-today': ['X']
    }));
  });

  it('validates duplicate shortcuts and shows warning', () => {
    render(<ShortcutEditor shortcuts={mockShortcuts} onUpdate={mockOnUpdate} />);

    // Try to change 'later-today' to 'T' (which duplicates 'tomorrow')
    const inputL = screen.getByDisplayValue('L');
    fireEvent.change(inputL, { target: { value: 'T' } });

    expect(toast.warning).toHaveBeenCalled();
    // Should NOT update
    expect(mockOnUpdate).not.toHaveBeenCalled();
  });

  // The popup matches a shortcut as the bare key and as Shift+key (window scope).
  // Only letters and digits do both: symbols are themselves Shift+digit, and Space is
  // the popup's "activate focused option" key.
  it.each(['!', '(', ' ', '-', '©'])('ignores %j and keeps the current shortcut', (char) => {
    render(<ShortcutEditor shortcuts={mockShortcuts} onUpdate={mockOnUpdate} />);

    fireEvent.change(screen.getByDisplayValue('L'), { target: { value: `L${char}` } });

    expect(mockOnUpdate).not.toHaveBeenCalled();
  });

  it('accepts a digit', () => {
    render(<ShortcutEditor shortcuts={mockShortcuts} onUpdate={mockOnUpdate} />);

    fireEvent.change(screen.getByDisplayValue('L'), { target: { value: 'L9' } });

    expect(mockOnUpdate).toHaveBeenCalledWith({ 'later-today': ['9'] });
  });

  it('clears the shortcut when the input is emptied', () => {
    render(<ShortcutEditor shortcuts={mockShortcuts} onUpdate={mockOnUpdate} />);

    fireEvent.change(screen.getByDisplayValue('L'), { target: { value: '' } });

    expect(mockOnUpdate).toHaveBeenCalledWith({ 'later-today': [] });
  });

  it('labels each shortcut input with its action', async () => {
    const user = userEvent.setup();
    render(<ShortcutEditor shortcuts={mockShortcuts} onUpdate={mockOnUpdate} />);
    for (const action of SNOOZE_ACTIONS) {
      // The visible label is wired to its input: clicking it focuses that input
      await user.click(screen.getByText(action.label));
      expect(screen.getByRole('textbox', { name: action.label })).toHaveFocus();
    }
    expect(screen.getByRole('textbox', { name: 'Later today' })).toHaveValue('L');
  });
});
