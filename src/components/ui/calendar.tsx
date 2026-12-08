import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { DayPicker, type ChevronProps, type DayPickerProps } from "react-day-picker";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

export type CalendarProps = DayPickerProps;

const CHEVRONS = { left: ChevronLeft, right: ChevronRight, up: ChevronUp, down: ChevronDown };

// At module scope so the calendar keeps one component identity: made inline, every render (the
// popup redraws each minute) would give new types, and React would replace the elements they
// render. The dropdown's chevron is smaller and muted, as before the move to react-day-picker 10.
const COMPONENTS: DayPickerProps["components"] = {
  Chevron: ({ orientation = "left" }: ChevronProps) => {
    const Icon = CHEVRONS[orientation];
    return orientation === "down"
      ? <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      : <Icon className="h-4 w-4" />;
  },
};

// Day state comes as data-* attributes on the cell (<td class="group">), so the button inside
// styles itself from them with group-data-[...] variants. Today's text colour is set on the cell
// and inherited, so the button's own disabled colour wins when today can no longer be picked,
// whatever order Tailwind emits the two rules in.
const DAY_BUTTON = cn(
  buttonVariants({ variant: "ghost" }),
  "h-9 w-9 p-0 font-normal disabled:text-muted-foreground",
  "group-data-[today]:bg-accent",
  "group-data-[outside]:text-muted-foreground group-data-[outside]:opacity-50",
  "group-data-[selected]:bg-primary group-data-[selected]:text-primary-foreground",
  "group-data-[selected]:hover:bg-primary group-data-[selected]:hover:text-primary-foreground",
  "group-data-[selected]:focus:bg-primary group-data-[selected]:focus:text-primary-foreground",
);

const NAV_BUTTON = cn(
  buttonVariants({ variant: "outline" }),
  "pointer-events-auto h-7 w-7 bg-transparent p-0 opacity-50 hover:opacity-100 aria-disabled:pointer-events-none",
);

function Calendar({ className, classNames, showOutsideDays = true, ...props }: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      // Nav after the caption keeps the tab order month, year, previous, next.
      navLayout="after"
      className={cn("p-3", className)}
      classNames={{
        months: "flex flex-col sm:flex-row space-y-4 sm:space-x-4 sm:space-y-0",
        month: "relative",
        month_caption: "flex justify-center pt-1 items-center",
        dropdowns: "flex gap-1 items-center justify-center",
        // The native select fills its box, invisible, over a label drawn to match the design
        // (ADR-008), so the browser's own select keeps doing the keyboard and accessibility work.
        dropdown_root:
          "relative border border-input rounded-md shadow-xs focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px]",
        dropdown: "absolute inset-0 w-full h-full opacity-0 cursor-pointer",
        caption_label: "select-none font-medium rounded-md pl-2 pr-1 flex items-center gap-1 text-sm h-8",
        // Laid over the caption, as tall as a dropdown (h-8 plus its border), so the arrows sit
        // either side of it; only the buttons take clicks, so the dropdowns stay usable.
        nav: "pointer-events-none absolute inset-x-1 top-1 flex h-[34px] items-center justify-between",
        button_previous: NAV_BUTTON,
        button_next: NAV_BUTTON,
        month_grid: "mt-4 w-full border-collapse",
        weekdays: "flex",
        weekday: "text-muted-foreground rounded-md w-9 font-normal text-[0.8rem]",
        week: "flex w-full mt-2",
        day: "group relative h-9 w-9 p-0 text-center text-sm focus-within:z-20 data-[today]:text-accent-foreground data-[selected]:bg-accent first:data-[selected]:rounded-l-md last:data-[selected]:rounded-r-md",
        day_button: DAY_BUTTON,
        hidden: "invisible",
        ...classNames,
      }}
      components={COMPONENTS}
      {...props}
    />
  );
}

export { Calendar };
