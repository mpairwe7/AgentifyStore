import { useEffect } from 'react';
import { CheckCircle2, X } from 'lucide-react';

export interface ToastItem {
  readonly id: number;
  readonly text: string;
}

interface ToastRegionProps {
  readonly toast: ToastItem | null;
  readonly onDismiss: () => void;
}

export function ToastRegion({ toast, onDismiss }: ToastRegionProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDismiss, 3500);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  return (
    <div
      data-no-print="true"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 z-40 sm:left-auto sm:max-w-sm lg:bottom-5"
    >
      {toast && (
        <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl border border-brand-border bg-brand-soft px-4 py-2 text-sm font-semibold text-brand-ink shadow-lg">
          <span className="inline-flex min-w-0 items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{toast.text}</span>
          </span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-brand-ink transition-colors hover:bg-brand-soft-hover"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
