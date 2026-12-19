import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './Button';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  public state: State = { hasError: false };

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error is displayed cleanly to the user without crashing the entire tab.
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-canvas px-6">
          <div className="max-w-md rounded-xl border border-border bg-surface p-8 text-center">
            <h1 className="text-xl font-semibold text-text">Unexpected error</h1>
            <p className="mt-2 text-sm text-muted">
              The interface hit an unexpected error. Reload to continue.
            </p>
            <Button className="mt-5" onClick={() => window.location.reload()}>
              Reload page
            </Button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
