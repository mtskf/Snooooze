import { useEffect, useId, useRef, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { storage } from "@/utils/ChromeApi";
import { storeReviewLink } from "@/utils/browser";
import { REVIEW_PROMPT_KEY, dismissReviewPrompt, isReviewPromptDue } from "@/utils/reviewPrompt";

interface ReviewPromptProps {
  // Called when the prompt hides while it holds focus, so the page can put focus somewhere useful
  returnFocus: () => void;
}

/** Asks once for a store rating after enough snoozes; following the link or closing it ends it. */
export default function ReviewPrompt({ returnFocus }: ReviewPromptProps) {
  const [link] = useState(storeReviewLink);
  const [due, setDue] = useState(false);
  const titleId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  // The latest callback, read when a storage change arrives without resubscribing the listener
  const returnFocusRef = useRef(returnFocus);
  returnFocusRef.current = returnFocus;

  // Mirrors due synchronously: this page's own write arrives twice (its promise and the listener)
  const dueRef = useRef(false);

  // The one way the prompt follows the stored value: from this page or another Options tab
  const show = (value: unknown) => {
    const nextDue = isReviewPromptDue(value);
    const hidingWithFocus = dueRef.current && !nextDue && containerRef.current?.contains(document.activeElement);
    dueRef.current = nextDue;
    setDue(nextDue);
    if (hidingWithFocus) returnFocusRef.current();
  };

  useEffect(() => {
    if (!link) return;
    // Follows the stored value, so a page left open shows the prompt at the 10th snooze and
    // hides it when another Options tab dismisses it. The first read is dropped once a newer
    // change has arrived or this setup is gone (StrictMode runs effects twice).
    let readIsStale = false;
    const listener = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area !== "local" || !(REVIEW_PROMPT_KEY in changes)) return;
      readIsStale = true;
      show(changes[REVIEW_PROMPT_KEY].newValue);
    };
    chrome.storage.onChanged.addListener(listener);
    storage.getLocal(REVIEW_PROMPT_KEY).then((res) => {
      if (!readIsStale) show(res[REVIEW_PROMPT_KEY]);
    }).catch((error) => {
      console.error('Failed to load review prompt state:', error);
    });
    return () => {
      readIsStale = true;
      chrome.storage.onChanged.removeListener(listener);
    };
    // show reads only a state setter and refs, so the copy from the first render stays valid
  }, [link]);

  if (!link || !due) return null;

  // Hidden only once 'done' is saved: if the write fails, the prompt stays and can be used again
  const dismiss = () => {
    dismissReviewPrompt().then(() => show('done')).catch((error) => {
      console.error('Failed to save review prompt dismissal:', error);
      toast.error("Couldn't save. Please try again.");
    });
  };

  return (
    // role="group" replaces Alert's role="alert": a polite request should not interrupt a screen reader
    <Alert
      ref={containerRef}
      role="group"
      aria-labelledby={titleId}
      className="mb-4 flex items-center justify-between gap-4 py-3"
    >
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
