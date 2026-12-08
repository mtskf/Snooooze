import React from "react";
import { cn } from "@/lib/utils";
import { Kbd } from "@/components/ui/kbd";
import type { LucideIcon } from "lucide-react";

interface SnoozeItemData {
  id: string;
  label: string;
  icon: LucideIcon;
  color: string;
  shortcuts: readonly string[];
  /** When this option restores, once settings have loaded */
  time?: string;
}

interface SnoozeItemProps {
  item: SnoozeItemData;
  tabIndex: number;
  onFocus: () => void;
  onClick: () => void;
}

export const SnoozeItem = React.forwardRef<HTMLButtonElement, SnoozeItemProps>(function SnoozeItem(
  { item, tabIndex, onFocus, onClick },
  ref,
) {
  return (
    <button
      ref={ref}
      className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-secondary/50 transition-colors group text-left focus-visible:outline-none focus-visible:bg-secondary/70 focus-visible:ring-1 focus-visible:ring-primary"
      tabIndex={tabIndex}
      onFocus={onFocus}
      onClick={onClick}
      // A held Enter clicks once, like a held shortcut key (see useKeyboardNavigation)
      onKeyDown={(e) => {
        if (e.repeat && e.key === "Enter") e.preventDefault();
      }}
    >
      <div className="flex items-center gap-3">
        <item.icon className={cn("h-5 w-5", item.color)} />
        <span className="font-medium">{item.label}</span>
      </div>
      <div className="flex items-center gap-3">
        {item.time && <span className="text-xs text-muted-foreground tabular-nums">{item.time}</span>}
        <div className="flex gap-1">
          {item.shortcuts.map((key) => (
            <Kbd key={key}>{key}</Kbd>
          ))}
        </div>
      </div>
    </button>
  );
});
