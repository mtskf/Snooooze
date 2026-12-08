import React from "react";
import { Download, Trash2, AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import ConfirmDialog from "./ConfirmDialog";
import { clearAllSnoozedTabs, exportSnoozedTabs } from "./dataActions";

interface State {
  hasError: boolean;
  confirmOpen: boolean;
}

// Catches render errors on the Options page (e.g. a corrupted stored item) so the
// page does not go blank: the user can still export their tabs or delete them all.
export class OptionsErrorBoundary extends React.Component<React.PropsWithChildren, State> {
  deleteAllRef = React.createRef<HTMLButtonElement>();
  state: State = { hasError: false, confirmOpen: false };

  static getDerivedStateFromError(): Partial<State> {
    return { hasError: true };
  }

  // With the damaged data gone, remount the page instead of leaving the user here
  handleDeleteAll = async () => {
    if (await clearAllSnoozedTabs()) this.setState({ hasError: false, confirmOpen: false });
  };

  componentDidCatch(error: Error) {
    console.error("Options page failed to render:", error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="w-[672px] mx-auto py-8 space-y-4">
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Snoozed tabs could not be displayed</AlertTitle>
          <AlertDescription>
            Some saved data may be damaged. You can still export your tabs or delete them all.
          </AlertDescription>
        </Alert>
        <div className="flex gap-2">
          <Button variant="secondary" size="xs" className="h-7 text-[10px]" onClick={exportSnoozedTabs}>
            <Download className="mr-2 h-3 w-3" />
            Export
          </Button>
          <Button
            ref={this.deleteAllRef}
            size="xs"
            className="h-7 text-[10px] px-2 bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={() => this.setState({ confirmOpen: true })}
          >
            <Trash2 className="mr-2 h-3 w-3" />
            Delete All
          </Button>
        </div>
        <ConfirmDialog
          open={this.state.confirmOpen}
          onOpenChange={(confirmOpen) => this.setState({ confirmOpen })}
          title="Delete all snoozed tabs?"
          description="This can't be undone."
          confirmLabel="Delete All"
          destructive
          onConfirm={this.handleDeleteAll}
          returnFocus={() => this.deleteAllRef.current?.focus()}
        />
        {/* Options owns the other Toaster and is unmounted while this fallback shows, so only one exists */}
        <Toaster position="top-center" />
      </div>
    );
  }
}
