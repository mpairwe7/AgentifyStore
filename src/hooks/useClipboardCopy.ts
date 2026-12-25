import { useCallback, useEffect, useRef, useState } from 'react';

export function useClipboardCopy(resetMs = 1800) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const reset = useCallback(() => {
    clearTimer();
    setCopied(false);
    setCopyError(null);
  }, [clearTimer]);

  const copy = useCallback(
    async (text: string) => {
      if (!text) return;
      clearTimer();
      setCopyError(null);
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        timerRef.current = window.setTimeout(() => {
          setCopied(false);
          timerRef.current = null;
        }, resetMs);
      } catch {
        setCopied(false);
        setCopyError('Clipboard access denied. Select the text and copy manually.');
      }
    },
    [clearTimer, resetMs],
  );

  return { copied, copyError, copy, reset };
}
