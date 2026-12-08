import React from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Trash2, AppWindow, Repeat as RepeatIcon } from "lucide-react";
import { getColorScheme } from "@/utils/snoozeOptions";
import { formatDay, formatRepeat, formatTime, getHostname } from "@/utils/formatUtils";
import { FaviconImage } from "@/components/FaviconImage";
import { cn } from "@/lib/utils";
import type { SnoozedItemV2 } from "@/types";
import type { DayGroup } from "@/utils/selectors";

interface SnoozedListProps {
  dayGroups?: DayGroup[];
  /**
   * Each window group's stored member ids, display number and repeat label (null when no member
   * repeats); dayGroups may hold only a search's matches.
   */
  groups?: ReadonlyMap<string, { ids: string[]; number: number; repeat: string | null }>;
  onClearTab?: (tab: SnoozedItemV2) => void;
  /** Stops repeating: one tab's id, or every stored id of a group. */
  onStopRepeating?: (ids: string[]) => void;
  onClearGroup?: (groupId: string, groupItems: SnoozedItemV2[]) => void;
  onRestoreGroup?: (groupId: string) => void;
  appearance?: "default" | "vivid" | "heatmap";
  /** Timezone days and times are shown in (see resolveTimezone). */
  timezone: string;
  /** Shown when there are no days; the caller knows why (nothing snoozed, or no search match). */
  empty?: React.ReactNode;
}

// title is optional, and getStorageV2 doesn't retype it, so anything but a non-blank
// string falls back to the URL, for the row's link text and its Delete name alike.
const tabName = (tab: SnoozedItemV2) =>
  (typeof tab.title === "string" && tab.title.trim()) || tab.url;

const RepeatLabel = ({ text }: { text: string }) => (
  <>
    <span>•</span>
    <span className="flex items-center gap-1">
      <RepeatIcon className="h-3 w-3" aria-hidden="true" />
      {text}
    </span>
  </>
);

const SnoozedList = React.memo(
  ({
    dayGroups = [],
    groups,
    onClearTab,
    onStopRepeating,
    onClearGroup,
    onRestoreGroup,
    appearance = "default",
    timezone,
    empty = "No snoozed tabs.",
  }: SnoozedListProps) => {
    const deleteHoverStyle = cn(getColorScheme(appearance)["delete-hover"], "hover:bg-transparent");
    // Opening a repeating tab must not remove it, which would silently end the series
    const openTab = (tab: SnoozedItemV2) => {
      if (!tab.repeat) onClearTab?.(tab);
    };
    const stopRepeatingButton = (name: string, ids: string[]) =>
      onStopRepeating && (
        <Button
          variant="ghost"
          size="xs"
          aria-label={`Stop repeating ${name}`}
          onClick={() => onStopRepeating(ids)}
          className="text-muted-foreground"
        >
          Stop repeating
        </Button>
      );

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
                  // Under a search groupItems holds only the matches, but Restore and Delete act
                  // on the whole group, so the count is the group's full size. The number (shown,
                  // and in both button names) tells apart groups that otherwise look the same.
                  const info = groups?.get(groupId);
                  const size = info?.ids.length ?? groupItems.length;
                  const countText =
                    groupItems.length < size ? `${groupItems.length} of ${size} tabs` : `${size} tabs`;
                  const title = info ? `Window Group ${info.number}` : "Window Group";
                  const groupName = `${title}, ${size} tabs, ${formatDay(day.date, timezone)}, ${formatTime(groupItems[0].popTime, timezone)}`;
                  return (
                    <Card
                      key={`${groupId}-${index}`}
                      className="p-0 bg-card hover:bg-accent/5 transition-colors overflow-hidden"
                    >
                      {/* Group Header - Styled like a Snoozed Tab Item. A real button (not a
                          clickable div) so the group can be restored from the keyboard. It spans
                          the whole header, as the old clickable div did, and Delete is laid over
                          its right end because buttons can't nest. */}
                      <div
                        className={cn(
                          "relative border-b border-border/40",
                          onRestoreGroup && "hover:bg-accent/10 transition-colors"
                        )}
                      >
                        <button
                          type="button"
                          disabled={!onRestoreGroup}
                          aria-label={`Restore ${groupName}`}
                          onClick={() => onRestoreGroup?.(groupId)}
                          // Right padding keeps the text clear of the buttons on top
                          className={cn(
                            "flex w-full items-center gap-3 p-3 text-left enabled:cursor-pointer focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary",
                            info?.repeat && onStopRepeating ? "pr-44" : "pr-14"
                          )}
                        >
                          {/* Icon Facade */}
                          <div className="w-4 h-4 ml-1 flex items-center justify-center bg-muted/40 text-foreground rounded-[2px]">
                            <AppWindow className="w-3 h-3" />
                          </div>
                          <div className="flex flex-col">
                            <span className="text-sm font-medium hover:underline">
                              {title}
                            </span>
                            <span className="text-xs text-muted-foreground flex gap-2">
                              <span>{countText}</span>
                              <span>•</span>
                              <span>{formatTime(groupItems[0].popTime, timezone)}</span>
                              {info?.repeat && <RepeatLabel text={info.repeat} />}
                            </span>
                          </div>
                        </button>
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1">
                          {info?.repeat && stopRepeatingButton(groupName, info.ids)}
                          {onClearGroup && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete ${groupName}`}
                              onClick={() => onClearGroup(groupId, groupItems)}
                              className={cn(
                                "h-8 w-8 text-muted-foreground transition-colors",
                                deleteHoverStyle
                              )}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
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
                                onClick={() => openTab(tab)}
                                className="text-sm truncate hover:underline block max-w-[350px] text-muted-foreground hover:text-foreground transition-colors"
                              >
                                {tabName(tab)}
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
                            onClick={() => openTab(tab)}
                            className="text-sm font-medium truncate hover:underline block max-w-[400px]"
                          >
                            {tabName(tab)}
                          </a>
                          <span className="text-xs text-muted-foreground flex gap-2">
                            <span>{getHostname(tab.url)}</span>
                            <span>•</span>
                            <span>{formatTime(tab.popTime, timezone)}</span>
                            {tab.repeat && <RepeatLabel text={formatRepeat(tab.repeat)} />}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {tab.repeat && stopRepeatingButton(tabName(tab), [tab.id])}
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
                      </div>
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
