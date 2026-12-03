import React from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Trash2, AppWindow } from "lucide-react";
import { DELETE_HOVER_CLASSES } from "@/utils/constants";
import { formatDay, formatTime, getHostname } from "@/utils/formatUtils";
import { FaviconImage } from "@/components/FaviconImage";
import { cn } from "@/lib/utils";
import type { SnoozedItemV2 } from "@/types";
import type { DayGroup } from "@/utils/selectors";

interface SnoozedListProps {
  dayGroups?: DayGroup[];
  onClearTab?: (tab: SnoozedItemV2) => void;
  onClearGroup?: (groupId: string, groupItems: SnoozedItemV2[]) => void;
  onRestoreGroup?: (groupId: string) => void;
  appearance?: "default" | "vivid" | "heatmap";
  /** Timezone days and times are shown in (see resolveTimezone). */
  timezone: string;
  /** Shown when there are no days; the caller knows why (nothing snoozed, or no search match). */
  empty?: React.ReactNode;
}

// title is optional in storage, so fall back to the URL rather than "Delete undefined".
const tabName = (tab: SnoozedItemV2) => tab.title?.trim() || tab.url;

const SnoozedList = React.memo(
  ({
    dayGroups = [],
    onClearTab,
    onClearGroup,
    onRestoreGroup,
    appearance = "default",
    timezone,
    empty = "No snoozed tabs.",
  }: SnoozedListProps) => {
    const deleteHoverStyle = cn(DELETE_HOVER_CLASSES[appearance], "hover:bg-transparent");

    const renderList = () => {
      if (!dayGroups || dayGroups.length === 0) {
        return (
          <div className="text-center p-8 text-muted-foreground">
            {empty}
          </div>
        );
      }

      return dayGroups.map((day) => {
        const { displayItems } = day;
        const tabCount = displayItems.reduce(
          (sum, item) => sum + (item.type === "group" ? item.groupItems.length : 1),
          0
        );

        return (
          <div key={day.key} className="mb-6">
            <h3 className="text-sm font-medium mb-2 ml-1 text-muted-foreground">
              {formatDay(day.date, timezone)} · {tabCount}
            </h3>
            <div className="grid gap-2">
              {displayItems.map((item, index) => {
                if (item.type === "group") {
                  const { groupId, groupItems } = item;
                  return (
                    <Card
                      key={`${groupId}-${index}`}
                      className="p-0 bg-card hover:bg-accent/5 transition-colors overflow-hidden"
                    >
                      {/* Group Header - Styled like a Snoozed Tab Item. A real button (not a
                          clickable div) so the group can be restored from the keyboard; the
                          delete button sits beside it because buttons can't nest. */}
                      <div
                        className={cn(
                          "flex flex-row items-stretch justify-between border-b border-border/40",
                          onRestoreGroup && "hover:bg-accent/10 transition-colors"
                        )}
                      >
                        <button
                          type="button"
                          disabled={!onRestoreGroup}
                          // Day and time tell groups apart. No count: under a search groupItems holds
                          // only the matches, while Restore opens the whole group.
                          aria-label={`Restore Window Group, ${formatDay(day.date, timezone)}, ${formatTime(groupItems[0].popTime, timezone)}`}
                          onClick={() => onRestoreGroup?.(groupId)}
                          // p-3 lives on the button so the whole header (bar Delete) restores, as the old clickable div did
                          className="flex flex-1 items-center gap-3 p-3 text-left enabled:cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary"
                        >
                          {/* Icon Facade */}
                          <div className="w-4 h-4 ml-1 flex items-center justify-center bg-muted/40 text-foreground rounded-[2px]">
                            <AppWindow className="w-3 h-3" />
                          </div>
                          <div className="flex flex-col">
                            <span className="text-sm font-medium hover:underline">
                              Window Group
                            </span>
                            <span className="text-xs text-muted-foreground flex gap-2">
                              <span>{groupItems.length} tabs</span>
                              <span>•</span>
                              <span>{formatTime(groupItems[0].popTime, timezone)}</span>
                            </span>
                          </div>
                        </button>
                        {onClearGroup && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Delete window group"
                            onClick={() => onClearGroup(groupId, groupItems)}
                            className={cn(
                              "h-8 w-8 self-center mr-3 text-muted-foreground transition-colors",
                              deleteHoverStyle
                            )}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>

                      {/* Inner Tabs List */}
                      <div className="p-3 pl-12 bg-muted/10">
                        {groupItems.map((tab, idx) => (
                          <div
                            key={`${tab.url}-${tab.creationTime}-${idx}`}
                            className="flex flex-row items-center justify-between group py-1"
                          >
                            <div className="flex items-center gap-2 overflow-hidden">
                              <FaviconImage
                                src={tab.favicon}
                                className="w-3 h-3 grayscale opacity-70"
                                fallbackClassName="w-3 h-3 text-muted-foreground opacity-70"
                              />
                              <a
                                href={tab.url}
                                target="_blank"
                                rel="noreferrer"
                                onClick={() => onClearTab?.(tab)}
                                className="text-sm truncate hover:underline block max-w-[350px] text-muted-foreground hover:text-foreground transition-colors"
                              >
                                {tab.title}
                              </a>
                            </div>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete ${tabName(tab)}`}
                              onClick={() => onClearTab?.(tab)}
                              className={cn(
                                "h-8 w-8 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity text-muted-foreground",
                                deleteHoverStyle
                              )}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </Card>
                  );
                } else {
                  const tab = item.data;
                  return (
                    <Card
                      key={`${tab.url}-${tab.creationTime}-${index}`}
                      className="flex flex-row items-center p-3 justify-between hover:bg-accent/5 transition-colors"
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        <FaviconImage
                          src={tab.favicon}
                          className="w-4 h-4 ml-1"
                          fallbackClassName="w-4 h-4 ml-1 text-muted-foreground"
                        />
                        <div className="flex flex-col overflow-hidden">
                          <a
                            href={tab.url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => onClearTab?.(tab)}
                            className="text-sm font-medium truncate hover:underline block max-w-[400px]"
                          >
                            {tab.title}
                          </a>
                          <span className="text-xs text-muted-foreground flex gap-2">
                            <span>{getHostname(tab.url)}</span>
                            <span>•</span>
                            <span>{formatTime(tab.popTime, timezone)}</span>
                          </span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${tabName(tab)}`}
                        onClick={() => onClearTab?.(tab)}
                        className={cn(
                          "h-8 w-8 text-muted-foreground transition-colors",
                          deleteHoverStyle
                        )}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </Card>
                  );
                }
              })}
            </div>
          </div>
        );
      });
    };

    return <div>{renderList()}</div>;
  },
);

export default SnoozedList;
