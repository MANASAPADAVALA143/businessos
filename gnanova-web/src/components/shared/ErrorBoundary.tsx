import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected UI error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
          <div className="w-full max-w-md rounded-xl border border-border-subtle bg-surface p-6 text-center shadow-[var(--shadow-lg)]">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--status-error-bg)] text-[var(--status-error-text)]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h1 className="text-[16px] font-semibold text-ink-primary">Something went wrong</h1>
            <p className="mt-1.5 text-[12.5px] text-ink-muted">{this.state.message}</p>
            <Button className="mt-4" onClick={() => window.location.reload()}>
              <RefreshCw className="h-3.5 w-3.5" /> Reload Application
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
