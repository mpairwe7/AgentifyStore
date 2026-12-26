import { CheckCircle2, Circle, X } from 'lucide-react';

interface WalkthroughStep {
  readonly id: string;
  readonly label: string;
  readonly done: boolean;
  readonly disabledWhenBusy?: boolean;
  readonly onRun: () => void;
}

interface JudgeWalkthroughBarProps {
  readonly manifestVerified: boolean;
  readonly hasNegotiatedOrBundled: boolean;
  readonly hasPeerConsented: boolean;
  readonly hasBlockedInjection: boolean;
  readonly hasCompletedOrder: boolean;
  readonly busy: boolean;
  readonly onDismiss: () => void;
  readonly onOpenProtocols: () => void;
  readonly onRunBundle: () => void;
  readonly onOpenPeers: () => void;
  readonly onTestInjection: () => void;
  readonly onOpenCheckout: () => void;
}

export function JudgeWalkthroughBar({
  manifestVerified,
  hasNegotiatedOrBundled,
  hasPeerConsented,
  hasBlockedInjection,
  hasCompletedOrder,
  busy,
  onDismiss,
  onOpenProtocols,
  onRunBundle,
  onOpenPeers,
  onTestInjection,
  onOpenCheckout,
}: JudgeWalkthroughBarProps) {
  const steps: readonly WalkthroughStep[] = [
    { id: 'verify', label: 'Verify Provenance', done: manifestVerified, onRun: onOpenProtocols },
    { id: 'bundle', label: 'Assemble & Negotiate', done: hasNegotiatedOrBundled, disabledWhenBusy: true, onRun: onRunBundle },
    { id: 'peer', label: 'Connect Peer', done: hasPeerConsented, onRun: onOpenPeers },
    { id: 'inject', label: 'Block Injection', done: hasBlockedInjection, disabledWhenBusy: true, onRun: onTestInjection },
    { id: 'ap2', label: 'Sign AP2 Order', done: hasCompletedOrder, disabledWhenBusy: true, onRun: onOpenCheckout },
  ];

  const completed = steps.filter((s) => s.done).length;

  return (
    <section
      data-no-print="true"
      aria-label="Guided demo walkthrough"
      className="mb-4 rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-xs sm:px-4 xl:flex xl:items-center xl:justify-between xl:gap-3"
    >
      <div className="flex flex-nowrap items-center justify-between gap-2 xl:shrink-0">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
          <span className="truncate font-semibold text-ink">Judge Walkthrough</span>
          <span className="tabular-nums shrink-0 rounded-md border border-brand-border bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-ink">
            {completed}/{steps.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss judge walkthrough"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition-colors hover:bg-surface-muted hover:text-ink xl:hidden"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="-mx-1.5 mt-0.5 flex flex-nowrap gap-2 overflow-x-auto px-1.5 py-1.5 md:m-0 md:mt-2 md:flex-wrap md:overflow-visible md:p-0 xl:m-0 xl:flex-1 xl:justify-center xl:p-0">
        {steps.map((step) => (
          <button
            key={step.id}
            type="button"
            disabled={busy && Boolean(step.disabledWhenBusy)}
            onClick={step.onRun}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors duration-[var(--duration-fast)] disabled:opacity-60 ${
              step.done
                ? 'border-brand-border bg-brand-soft text-brand-ink hover:bg-brand-soft-hover'
                : 'border-control-border bg-surface-muted/70 text-ink hover:border-brand hover:bg-brand-soft'
            }`}
          >
            {step.done ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Circle className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
            )}
            {step.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss judge walkthrough"
        className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition-colors hover:bg-surface-muted hover:text-ink xl:inline-flex"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </section>
  );
}
