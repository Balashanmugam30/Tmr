import React, { createContext, useContext } from 'react';
import { Link } from 'react-router-dom';

const ChunkRetryContext = createContext<number>(0);
export const useChunkRetryToken = () => useContext(ChunkRetryContext);

interface ChunkErrorBoundaryProps {
  children: React.ReactNode;
  routeKey?: string;
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
  retryToken: number;
  errorMessage: string;
}

function isChunkLoadError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '');
  return /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    msg
  );
}

/**
 * Isolates dynamic route chunk load failures inside `<RootLayout>` so the persistent Navbar/Footer
 * stay mounted and users can cleanly retry without losing unsaved state or looping infinitely.
 */
export class ChunkErrorBoundary extends React.Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  state: ChunkErrorBoundaryState = {
    hasError: false,
    retryToken: 0,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: unknown): Partial<ChunkErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage:
        error instanceof Error
          ? error.message
          : 'Unable to load the requested view.',
    };
  }

  componentDidUpdate(prevProps: ChunkErrorBoundaryProps): void {
    if (prevProps.routeKey !== this.props.routeKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  private handleRetry = () => {
    if (
      isChunkLoadError(this.state.errorMessage) &&
      typeof window !== 'undefined' &&
      window.navigator?.onLine !== false
    ) {
      try {
        const reloadKey = `tmr:chunk-reload:${window.location.pathname}`;
        const prev = Number(window.sessionStorage.getItem(reloadKey) || '0');
        const now = Date.now();
        if (!Number.isFinite(prev) || now - prev > 15000) {
          window.sessionStorage.setItem(reloadKey, String(now));
          window.location.reload();
          return;
        }
      } catch {
        // Ignore restricted sessionStorage contexts and fall through to React retry
      }
    }
    this.setState((prev) => ({
      hasError: false,
      retryToken: prev.retryToken + 1,
      errorMessage: '',
    }));
  };

  private handleHardReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      const chunkErr = isChunkLoadError(this.state.errorMessage);
      return (
        <section
          role="alert"
          aria-live="assertive"
          className="min-h-[75vh] w-full bg-[#050505] text-[#F5F4EF] flex items-center justify-center px-6 pt-32 pb-20 font-manrope"
        >
          <div className="max-w-lg w-full rounded-2xl border border-white/15 bg-[#0D0D0D] p-8 sm:p-10 shadow-2xl space-y-6">
            <span className="inline-block font-mono text-xs font-bold uppercase tracking-[0.22em] text-[#FF4B00]">
              {chunkErr ? 'CONNECTION INTERRUPTED' : 'VIEW UNAVAILABLE'}
            </span>
            <h1 className="font-intertight font-extrabold text-2xl sm:text-3xl uppercase tracking-tight text-white">
              {chunkErr ? 'This page could not finish loading.' : 'Something interrupted this view.'}
            </h1>
            <p className="text-sm text-[#D8D8D5] leading-relaxed">
              Your connection may have dropped momentarily or a newer version of TMR AI Car Care was just deployed. Try loading the view again.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleRetry}
                className="px-6 py-3 min-h-[44px] bg-[#FF4B00] hover:bg-white text-white hover:text-[#111111] font-extrabold text-xs uppercase tracking-widest rounded transition-colors cursor-pointer"
              >
                Retry Loading
              </button>
              <button
                type="button"
                onClick={this.handleHardReload}
                className="px-6 py-3 min-h-[44px] border border-white/25 hover:border-white text-white font-bold text-xs uppercase tracking-widest rounded transition-colors cursor-pointer"
              >
                Reload Page
              </button>
              <Link
                to="/"
                className="px-4 py-3 min-h-[44px] inline-flex items-center text-xs font-bold uppercase tracking-widest text-[#A0A0A0] hover:text-white transition-colors"
              >
                Back Home
              </Link>
            </div>
          </div>
        </section>
      );
    }

    return (
      <ChunkRetryContext.Provider value={this.state.retryToken}>
        <React.Fragment key={`${this.props.routeKey || 'root'}:${this.state.retryToken}`}>
          {this.props.children}
        </React.Fragment>
      </ChunkRetryContext.Provider>
    );
  }
}
