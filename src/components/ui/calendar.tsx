import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import {
  DayButton,
  DayPicker,
  dateMatchModifiers,
  useDayPicker,
  type ChevronProps,
  type DayButtonProps,
  type DayPickerProps,
  type DayProps,
  type Modifiers,
} from "react-day-picker";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

export type CalendarProps = DayPickerProps;

const CHEVRONS = { left: ChevronLeft, right: ChevronRight, up: ChevronUp, down: ChevronDown };

// A day's look from its state, in the precedence react-day-picker 8 gave it: a later entry wins,
// since cn() keeps the last of any conflicting classes. Set from the modifiers rather than the
// button's :disabled, because v10 marks a focused disabled day aria-disabled instead (a calendar
// left open across start-day turns the focused today that way).
const dayLook = (m: Modifiers) =>
  cn(
    buttonVariants({ variant: "ghost" }),
    "h-9 w-9 p-0 font-normal",
    m.today && "bg-accent text-accent-foreground",
    m.outside && "text-muted-foreground opacity-50",
    m.disabled && "pointer-events-none text-muted-foreground opacity-50",
    m.selected &&
      "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground focus:bg-primary focus:text-primary-foreground",
    m.selected && m.outside && "bg-accent/50 text-muted-foreground opacity-30",
  );

// At module scope so the calendar keeps one component identity: made inline, every render (the
// popup redraws each minute) would give new types, and React would replace the elements they
// render.
const COMPONENTS: DayPickerProps["components"] = {
  // The dropdown's chevron is smaller and muted, as it was with react-day-picker 8.
  Chevron: ({ orientation = "left" }: ChevronProps) => {
    const Icon = CHEVRONS[orientation];
    return orientation === "down"
      ? <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      : <Icon className="h-4 w-4" />;
  },
  Day: function Day({ day, modifiers, className, children, ...props }: DayProps) {
    const { dayPickerProps: { showOutsideDays, startMonth, endMonth, hidden } } = useDayPicker();
    // Outside days before startMonth or after endMonth: v10 hides them, v8 showed them as
    // disabled days, so draw that again. A day hidden on purpose (the hidden prop) stays empty.
    const { date } = day;
    const pastNavEnd =
      modifiers.hidden && day.outside && showOutsideDays &&
      ((startMonth && date < new Date(startMonth.getFullYear(), startMonth.getMonth(), 1)) ||
        (endMonth && date >= new Date(endMonth.getFullYear(), endMonth.getMonth() + 1, 1))) &&
      !(hidden && dateMatchModifiers(date, hidden));
    return (
      <td
        {...(props as React.TdHTMLAttributes<HTMLTableCellElement>)}
        className={cn(
          className,
          "relative h-9 w-9 p-0 text-center text-sm focus-within:z-20",
          modifiers.selected && "bg-accent first:rounded-l-md last:rounded-r-md",
          modifiers.selected && modifiers.outside && "bg-accent/50",
        )}
      >
        {pastNavEnd
          ? (
            <button type="button" disabled tabIndex={-1} className={dayLook({ ...modifiers, disabled: true })}>
              {date.getDate()}
            </button>
          )
          : children}
      </td>
    );
  },
  DayButton: ({ modifiers, className, ...props }: DayButtonProps) => (
    <DayButton {...props} modifiers={modifiers} className={cn(className, dayLook(modifiers))} />
  ),
};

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
          "relative border border-input rounded-md shadow-2xs focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px]",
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
        ...classNames,
      }}
      components={COMPONENTS}
      {...props}
    />
  );
}

export { Calendar };
