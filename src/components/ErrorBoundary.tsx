import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

export interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  maxRetries?: number;
  showDashboardAction?: boolean;
  onReturnToDashboard?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  retryCount: number;
  lastResetKey?: string;
}

const DEFAULT_MAX_RETRIES = 2;

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      retryCount: 0,
      lastResetKey: props.resetKey,
    };
  }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(
    props: ErrorBoundaryProps,
    state: ErrorBoundaryState
  ): Partial<ErrorBoundaryState> | null {
    if (props.resetKey !== state.lastResetKey) {
      return {
        hasError: false,
        retryCount: 0,
        lastResetKey: props.resetKey,
      };
    }
    return null;
  }

  override componentDidCatch(_error: Error, _errorInfo: ErrorInfo): void {
    // Intentionally suppress technical details and stack traces in user-facing UI.
  }

  private handleRetry = () => {
    const maxRetries = this.props.maxRetries ?? DEFAULT_MAX_RETRIES;
    if (this.state.retryCount >= maxRetries) {
      return;
    }
    this.setState((prev) => ({
      hasError: false,
      retryCount: prev.retryCount + 1,
    }));
  };

  private handleReturnToDashboard = () => {
    this.setState({
      hasError: false,
      retryCount: 0,
    });
    this.props.onReturnToDashboard?.();
  };

  private handleReloadPage = () => {
    if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      window.location.reload();
    }
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const maxRetries = this.props.maxRetries ?? DEFAULT_MAX_RETRIES;
    const canRetry = this.state.retryCount < maxRetries;
    const showDashboard = Boolean(
      this.props.onReturnToDashboard && (this.props.showDashboardAction ?? true)
    );

    return (
      <div
        role="alert"
        aria-live="assertive"
        className="flex h-full min-h-[320px] items-center justify-center p-6"
      >
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] shadow-xl p-6 space-y-4 text-center">
          <div className="h-11 w-11 mx-auto rounded-xl bg-[#F59E0B]/15 text-[#F59E0B] flex items-center justify-center">
            <AlertTriangle className="h-5 w-5" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-[#F8FAFC]">
              Unable to Load Workspace View
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {canRetry
                ? 'Something interrupted loading this section. Your saved diagrams remain safely stored in browser storage.'
                : 'This section could not recover after multiple attempts. Reload the page or return to the Dashboard.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {canRetry ? (
              <button
                type="button"
                onClick={this.handleRetry}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Try Again
              </button>
            ) : (
              <button
                type="button"
                onClick={this.handleReloadPage}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reload Page
              </button>
            )}

            {showDashboard && (
              <button
                type="button"
                onClick={this.handleReturnToDashboard}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Home className="h-3.5 w-3.5" />
                Return to Dashboard
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
