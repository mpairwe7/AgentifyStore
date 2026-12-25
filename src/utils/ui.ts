export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function sanitizeDomId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-');
}
