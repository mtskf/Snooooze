import { useId } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

interface WelcomeCardProps {
  // The popup's global shortcut, or null when Chrome reports none (unset, or not reported by older Chrome)
  shortcut: string | null;
  onOpenSettings: () => void;
  onDismiss: () => void;
}

/** First-install guide: the snooze loop in three steps, the shortcut and a way into Settings. */
export default function WelcomeCard({ shortcut, onOpenSettings, onDismiss }: WelcomeCardProps) {
  const titleId = useId();

  return (
    <Card role="region" aria-labelledby={titleId} className="mb-4">
      <CardHeader className="pb-3">
        <CardTitle id={titleId}>Welcome to Snooooze</CardTitle>
        <p className="text-sm text-muted-foreground">
          Close a tab now and it'll reopen when you need it.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>
            {shortcut ? (
              <>
                Go to a web page you want to come back to, then press{" "}
                <Kbd className="h-5 px-1.5 text-xs">{shortcut}</Kbd> or click the Snooooze
                icon. You can pin it to the toolbar from the puzzle-piece menu.
              </>
            ) : (
              <>
                Go to a web page you want to come back to, then open the puzzle-piece menu and
                click Snooooze. If it's pinned, click its toolbar icon.
              </>
            )}
          </li>
          <li>
            Choose a time, like Tomorrow, or press the letter shown next to it. The tab
            closes right away.
          </li>
          <li>
            Your tab reopens automatically at the time you chose. Until then, you'll find it
            here under Snoozed.
          </li>
        </ol>
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            Change times, keys, and colors in Settings.
          </p>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" size="sm" onClick={onOpenSettings}>
              Open Settings
            </Button>
            <Button size="sm" onClick={onDismiss}>
              Got it
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
