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
    storage.getLocal(REVIEW_PROMPT_KEY).then((res) => {
      setDue(isReviewPromptDue(res[REVIEW_PROMPT_KEY]));
    }).catch((error) => {
      console.error('Failed to load review prompt state:', error);
    });
  }, [link]);

  if (!link || !due) return null;

  const dismiss = () => {
    setDue(false);
    dismissReviewPrompt().catch((error) => {
      console.error('Failed to save review prompt dismissal:', error);
    });
    onDismissed();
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
