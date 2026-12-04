import { useEffect, useId, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { storage } from "@/utils/ChromeApi";
import { storeReviewLink } from "@/utils/browser";
import { REVIEW_PROMPT_KEY, dismissReviewPrompt, isReviewPromptDue } from "@/utils/reviewPrompt";

interface ReviewPromptProps {
  // Called when the prompt goes away, so the page can put focus back somewhere useful
  onDismissed: () => void;
}

/** Asks once for a store rating after enough snoozes; following the link or closing it ends it. */
export default function ReviewPrompt({ onDismissed }: ReviewPromptProps) {
  const [link] = useState(storeReviewLink);
  const [due, setDue] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!link) return;
    // Follows the stored value, so a page left open shows the prompt at the 10th snooze and
    // hides it when another Options tab dismisses it. A change seen before the first read
    // returns is newer than that read, so the read must not overwrite it.
    let changed = false;
    const listener = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area !== "local" || !(REVIEW_PROMPT_KEY in changes)) return;
      changed = true;
      setDue(isReviewPromptDue(changes[REVIEW_PROMPT_KEY].newValue));
    };
    chrome.storage.onChanged.addListener(listener);
    storage.getLocal(REVIEW_PROMPT_KEY).then((res) => {
      if (!changed) setDue(isReviewPromptDue(res[REVIEW_PROMPT_KEY]));
    }).catch((error) => {
      console.error('Failed to load review prompt state:', error);
    });
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [link]);

  if (!link || !due) return null;

  // Hidden only once 'done' is saved: if the write fails, the prompt stays and can be used again
  const dismiss = () => {
    dismissReviewPrompt().then(() => {
      setDue(false);
      onDismissed();
    }).catch((error) => {
      console.error('Failed to save review prompt dismissal:', error);
    });
  };

  return (
    // role="group" replaces Alert's role="alert": a polite request should not interrupt a screen reader
    <Alert role="group" aria-labelledby={titleId} className="mb-4 flex items-center justify-between gap-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <AlertTitle id={titleId} className="mb-0">How's Snooooze working for you?</AlertTitle>
        <a
          href={link.url}
          target="_blank"
          rel="noreferrer"
          onClick={dismiss}
          // A middle-click also opens the link (in a background tab) and fires no click
          onAuxClick={(e) => { if (e.button === 1) dismiss(); }}
          className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
        >
          Rate on the {link.storeName}
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 shrink-0 text-muted-foreground"
        aria-label="Dismiss rating request"
        onClick={dismiss}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </Button>
    </Alert>
  );
}
