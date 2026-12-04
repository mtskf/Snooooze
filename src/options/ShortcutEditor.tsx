import React from "react";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { SNOOZE_OPTIONS, getColorScheme, type Appearance, type SnoozeOption } from "@/utils/snoozeOptions";

interface ShortcutEditorProps {
  shortcuts: Record<string, string[]>;
  /** Receives only the changed actions */
  onUpdate: (changedShortcuts: Record<string, string[]>) => void;
  appearance?: Appearance;
}

const settingsLabel = (option: SnoozeOption) => option.settingsLabel ?? option.label;

export default function ShortcutEditor({
  shortcuts,
  onUpdate,
  appearance = "default",
}: ShortcutEditorProps) {
  const colorScheme = getColorScheme(appearance);

  const handleChange = (actionId: string, value: string) => {
    const char = value.slice(-1).toUpperCase(); // Take last char if multiple typed

    // Letters and digits only: the popup must match the key bare and with Shift (window
    // scope). Symbols are Shift+digit themselves, and Space activates the focused option.
    if (char && !/^[A-Z0-9]$/.test(char)) return; // Ignore, keep current value

    // Check for duplicates (only if char is valid)
    if (char) {
      const existingAction = Object.entries(shortcuts).find(
        ([id, keys]) => id !== actionId && keys.some(k => k.toUpperCase() === char)
      );
      if (existingAction) {
        const option = SNOOZE_OPTIONS.find((o) => o.id === existingAction[0]);
        const actionLabel = option ? settingsLabel(option) : existingAction[0];
        toast.warning(`"${char}" is already assigned to "${actionLabel}"`);
        return; // Don't update, keep current value
      }
    }

    // Only the changed action: the page's map may be defaults if its settings load failed
    onUpdate({ [actionId]: char ? [char] : [] });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Block modifiers and non-character keys
    if (e.key.length > 1 && e.key !== "Backspace" && e.key !== "Delete") {
      e.preventDefault();
    }
  };

  const renderActionRow = (action: SnoozeOption) => {
    const keys = shortcuts[action.id] || [];
    return (
      <div
        key={action.id}
        className="flex items-center justify-between text-sm"
      >
        <div className="flex items-center gap-3 text-muted-foreground">
          <action.icon className={`h-4 w-4 ${colorScheme[action.id]}`} />
          <label htmlFor={`shortcut-${action.id}`}>{settingsLabel(action)}</label>
        </div>
        <div className="flex gap-2 justify-end">
          <Input
            id={`shortcut-${action.id}`}
            value={keys[0] || ""}
            onChange={(e) => handleChange(action.id, e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-12 h-8 text-center uppercase font-mono text-xs"
            placeholder="-"
            maxLength={2}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-2">
      {SNOOZE_OPTIONS.map(renderActionRow)}
    </div>
  );
}
