import { Component, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  readonly children: ReactNode;
  readonly label?: string;
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
  readonly errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message || 'Unexpected rendering error.' };
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  override render() {
    if (!this.state.hasError) return this.props.children;
    const isChunkLoadError = /dynamically imported module|Loading chunk|ChunkLoadError/i.test(
      this.state.errorMessage,
    );
    return (
      <section
        role="alert"
        className="space-y-4 rounded-xl border border-danger-border bg-danger-soft p-6 text-danger-ink"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">
              Unable to render {this.props.label ?? 'this workspace panel'}
            </h2>
            <p className="text-sm">{this.state.errorMessage}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isChunkLoadError && (
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-brand-on transition-colors hover:bg-brand-hover"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try Again
            </button>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className={`inline-flex min-h-[44px] items-center rounded-lg px-4 text-sm font-semibold transition-colors ${
              isChunkLoadError
                ? 'bg-brand text-brand-on hover:bg-brand-hover'
                : 'border border-control-border bg-surface text-ink hover:bg-surface-muted'
            }`}
          >
            Reload Page
          </button>
        </div>
      </section>
    );
  }
}
