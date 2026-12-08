import React from "react";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import ShortcutEditor from "./ShortcutEditor";
import { DEFAULT_SHORTCUTS } from "@/utils/constants";
import type { Settings } from "@/types";

interface SnoozeActionSettingsProps {
  settings: Partial<Settings>;
  updateSetting: (key: keyof Settings, value: Record<string, string[]>) => void;
  // Resolves to the removed field (undefined if none was stored), or null if saving failed
  resetShortcuts: () => Promise<{ previous: Record<string, string[]> | undefined } | null>;
  restoreShortcuts: (previous: Record<string, string[]> | undefined) => Promise<void>;
  appearance?: "default" | "vivid" | "heatmap";
}

export default function SnoozeActionSettings({
  settings,
  updateSetting,
  resetShortcuts,
  restoreShortcuts,
  appearance = "default",
}: SnoozeActionSettingsProps) {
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
          // Applied at once. Undo puts the removed field back, and only while no shortcut was edited since.
          // Offered only once the reset is saved: a failed save already put the old shortcuts back.
          onClick={async () => {
            const saved = await resetShortcuts();
            if (!saved) return;
            toast("Shortcuts reset to default", {
              action: { label: "Undo", onClick: () => restoreShortcuts(saved.previous) },
            });
          }}
        >
          <RotateCcw className="mr-1.5 h-3 w-3" />
          Reset default
        </Button>
      </div>

      <ShortcutEditor
        shortcuts={Object.fromEntries(
          Object.entries({ ...DEFAULT_SHORTCUTS, ...settings.shortcuts }).map(([k, v]) => [k, [...v]])
        )}
        onUpdate={(newShortcuts) => updateSetting("shortcuts", newShortcuts)}
        appearance={appearance}
      />
    </div>
  );
}
