import React from "react";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import ShortcutEditor from "./ShortcutEditor";
import { DEFAULT_SHORTCUTS } from "@/utils/constants";
import type { Settings } from "@/types";

interface SnoozeActionSettingsProps {
  settings: Partial<Settings>;
  // Resolves to the stored value the write replaced (undefined if none), or null if saving failed
  updateSetting: (key: keyof Settings, value: Record<string, string[]>) => Promise<{ previous: unknown } | null>;
  appearance?: "default" | "vivid" | "heatmap";
}

export default function SnoozeActionSettings({
  settings,
  updateSetting,
  appearance = "default",
}: SnoozeActionSettingsProps) {
  // Readonly defaults copied to mutable arrays, merged under the user's own
  const toMutable = (shortcuts: Record<string, readonly string[]>): Record<string, string[]> =>
    Object.fromEntries(Object.entries(shortcuts).map(([k, v]) => [k, [...v]]));
  const shownShortcuts = () => toMutable({ ...DEFAULT_SHORTCUTS, ...settings.shortcuts });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between mb-2 mt-4">
        <span className="text-xs text-muted-foreground font-medium">
          Snooze Actions
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
          // Applied at once; Undo writes back what storage held (a compensating action, not a deferred commit).
          // Undo is offered only once the reset is saved: a failed save already put the old shortcuts back.
          onClick={async () => {
            const saved = await updateSetting("shortcuts", toMutable(DEFAULT_SHORTCUTS));
            if (!saved) return;
            // Nothing stored means the defaults were in effect
            const previous = (saved.previous ?? toMutable(DEFAULT_SHORTCUTS)) as Record<string, string[]>;
            toast("Shortcuts reset to default", {
              action: { label: "Undo", onClick: () => updateSetting("shortcuts", previous) },
            });
          }}
        >
          <RotateCcw className="mr-1.5 h-3 w-3" />
          Reset default
        </Button>
      </div>

      <ShortcutEditor
        shortcuts={shownShortcuts()}
        onUpdate={(newShortcuts) => updateSetting("shortcuts", newShortcuts)}
        appearance={appearance}
      />
    </div>
  );
}
