import { Component } from 'react';
import type { ReactNode, ErrorInfo } from 'react';
import { Link } from 'react-router-dom';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
  errorInfo?: ErrorInfo;
  retryCount: number;
}

const MAX_RETRIES = 3;

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    retryCount: 0,
  };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error(
      '[ErrorBoundary] Caught error:',
      error.message,
      '\nComponent Stack:',
      errorInfo.componentStack
    );

    this.setState({ errorInfo });

    // Production: send to error tracking
    // if (import.meta.env.PROD) {
    //   reportErrorToService({ error, errorInfo });
    // }
  }

  private handleRetry = (): void => {
    this.setState((prev) => ({
      hasError: false,
      error: undefined,
      errorInfo: undefined,
      retryCount: prev.retryCount + 1,
    }));
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallback) {
      return this.props.fallback;
    }

    const { error, errorInfo, retryCount } = this.state;
    const canRetry = retryCount < MAX_RETRIES;
    const isDev = import.meta.env.DEV;

    return (
      <div style={styles.container}>
        <div style={styles.emoji}>⚠️</div>

        <h1 style={styles.title}>Something went wrong</h1>

        <p style={styles.message}>
          {error?.message || 'An unexpected error occurred.'}
        </p>

        {retryCount > 0 && (
          <p style={styles.retryCounter}>
            Retry attempt: {retryCount} / {MAX_RETRIES}
          </p>
        )}

        {isDev && errorInfo?.componentStack && (
          <details style={styles.details}>
            <summary style={styles.summary}>
              🔍 Component Stack (dev only)
            </summary>
            <pre style={styles.stackTrace}>
              {errorInfo.componentStack}
            </pre>
          </details>
        )}

        <div style={styles.actions}>
          {canRetry && (
            <button
              className="btn btn-primary"
              onClick={this.handleRetry}
            >
              🔄 Try Again
            </button>
          )}
          <button
            className="btn btn-secondary"
            onClick={this.handleReload}
          >
            ↺ Reload Page
          </button>
          <Link to="/login" className="btn btn-secondary">
            🏠 Go Home
          </Link>
        </div>
      </div>
    );
  }
}

// ═══════════════════════════════════════
// Static styles — allocated once, never GC'd
// ═══════════════════════════════════════
const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column' as const,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100vh',
    background: 'var(--bg-body)',
    padding: '40px 20px',
    textAlign: 'center' as const,
  },
  emoji: {
    fontSize: 64,
    marginBottom: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: 800,
    color: 'var(--text-primary)',
    marginBottom: 8,
  },
  message: {
    color: 'var(--text-muted)',
    marginBottom: 8,
    maxWidth: 400,
  },
  retryCounter: {
    color: 'var(--warning)',
    fontSize: 13,
    marginBottom: 16,
  },
  details: {
    marginBottom: 24,
    maxWidth: 600,
    textAlign: 'left' as const,
    width: '100%',
  },
  summary: {
    cursor: 'pointer',
    color: 'var(--text-muted)',
    fontSize: 13,
    marginBottom: 8,
  },
  stackTrace: {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 8,
    padding: 12,
    fontSize: 11,
    color: 'var(--danger)',
    overflow: 'auto',
    maxHeight: 200,
    whiteSpace: 'pre-wrap' as const,
    wordBreak: 'break-word' as const,
  },
  actions: {
    display: 'flex',
    gap: 12,
    flexWrap: 'wrap' as const,
    justifyContent: 'center',
  },
} as const;