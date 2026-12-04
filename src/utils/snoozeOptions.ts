// Snooze options and their palettes, for the popup and options pages. Kept out of
// constants.ts: the service worker imports that, and the icons would pull React into it.
import {
  Archive,
  Armchair,
  Briefcase,
  CalendarDays,
  CalendarRange,
  Clock,
  Moon,
  Sun,
  type LucideIcon,
} from "lucide-react";
import type { Settings } from "@/types";

export interface SnoozeOption {
  id: string;
  label: string;
  /** Options-page label, for an option whose popup label changes with the time of day */
  settingsLabel?: string;
  icon: LucideIcon;
}

// Every snooze option, in popup order. Pick Date stays last: it opens the calendar
// instead of snoozing.
export const SNOOZE_OPTIONS: readonly SnoozeOption[] = [
  { id: "later-today", label: "Later today", icon: Clock },
  { id: "this-evening", label: "This evening", icon: Moon },
  { id: "tomorrow", label: "Tomorrow", settingsLabel: "Tomorrow / This morning (after midnight)", icon: Sun },
  { id: "this-weekend", label: "This weekend", settingsLabel: "This weekend / Next weekend (during weekend)", icon: Armchair },
  { id: "next-monday", label: "Next Monday", icon: Briefcase },
  { id: "in-a-week", label: "In a week", icon: CalendarRange },
  { id: "in-a-month", label: "In a month", icon: Archive },
  { id: "pick-date", label: "Pick Date", icon: CalendarDays },
];

// Default (monochromatic gradient)
const DEFAULT_COLORS = {
  "later-today": "text-sky-300",
  "this-evening": "text-sky-400",
  tomorrow: "text-blue-400",
  "this-weekend": "text-blue-500",
  "next-monday": "text-blue-600",
  "in-a-week": "text-indigo-500",
  "in-a-month": "text-indigo-600",
  "pick-date": "text-[#6540E9]",
} as const;

// Vivid (semantic colors)
const VIVID_COLORS = {
  "later-today": "text-[#22D3EE]",    // Cyan
  "this-evening": "text-[#A78BFA]",   // Purple
  tomorrow: "text-[#4F8CFF]",         // Blue
  "this-weekend": "text-[#22C55E]",   // Green
  "next-monday": "text-[#FACC15]",    // Yellow
  "in-a-week": "text-[#4F8CFF]",      // Blue
  "in-a-month": "text-[#A78BFA]",     // Purple
  "pick-date": "text-[#22D3EE]",      // Cyan
  "delete": "text-[#F43F5E]",         // Rose
} as const;

// Warm Heatmap (activity-based warmth)
const HEATMAP_COLORS = {
  "later-today": "text-[#FF2F6D]",    // Critical
  "this-evening": "text-[#FF3B3B]",   // Very Hot
  tomorrow: "text-[#FF5C1A]",         // Hot
  "this-weekend": "text-[#FF8C1A]",   // Warm
  "next-monday": "text-[#FF8C1A]",    // Warm
  "in-a-week": "text-[#FFB703]",      // Warm Start
  "in-a-month": "text-[#FFB703]/75",  // Warm Start (Dim)
  "pick-date": "text-[#FF8C1A]/60",   // Neutral (Escape)
  "delete": "text-[#FF2F6D]",         // Critical
} as const;

export type Appearance = NonNullable<Settings["appearance"]>;

// Text colour classes keyed by snooze option id, plus "delete" where the palette has its own
// (the default palette uses the theme's destructive colour instead)
export type ColorScheme = Readonly<Record<string, string>>;

const COLOR_SCHEMES: Record<Appearance, ColorScheme> = {
  default: DEFAULT_COLORS,
  vivid: VIVID_COLORS,
  heatmap: HEATMAP_COLORS,
};

// Appearance is read from storage unvalidated: anything but one of its own names, such as an
// inherited key like "constructor" or a non-string, falls back to the default palette
export const getColorScheme = (appearance: Appearance | undefined): ColorScheme =>
  typeof appearance === "string" && Object.hasOwn(COLOR_SCHEMES, appearance)
    ? COLOR_SCHEMES[appearance]
    : DEFAULT_COLORS;

// Hover colour of the delete buttons, per appearance. Spelled out in full because Tailwind only
// generates class names it finds literally in the source, never ones assembled at runtime
export const DELETE_HOVER_CLASSES = {
  default: "hover:text-destructive",
  vivid: "hover:text-[#F43F5E]",
  heatmap: "hover:text-[#FF2F6D]",
} as const;
