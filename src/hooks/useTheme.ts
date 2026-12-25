import { useCallback, useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'agentifystore:theme';

function hasMatchMedia(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function';
}

function readStoredPreference(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    return 'system';
  }
  return 'system';
}

function getSystemTheme(): ResolvedTheme {
  return hasMatchMedia() && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyThemeToDom(preference: ThemePreference, resolved: ResolvedTheme): void {
  const root = document.documentElement;
  if (preference === 'light' || preference === 'dark') {
    root.dataset['theme'] = preference;
  } else {
    delete root.dataset['theme'];
  }

  const lightMeta = document.querySelector<HTMLMetaElement>('meta[data-theme-color="light"]');
  const darkMeta = document.querySelector<HTMLMetaElement>('meta[data-theme-color="dark"]');
  const activeCanvas = getComputedStyle(root).getPropertyValue('--color-canvas').trim();

  if (preference === 'system') {
    const lightDefault = lightMeta?.getAttribute('data-default') ?? lightMeta?.content ?? activeCanvas;
    const darkDefault = darkMeta?.getAttribute('data-default') ?? darkMeta?.content ?? activeCanvas;
    if (lightMeta && lightDefault) lightMeta.setAttribute('content', lightDefault);
    if (darkMeta && darkDefault) darkMeta.setAttribute('content', darkDefault);
    return;
  }

  if (activeCanvas) {
    for (const meta of [lightMeta, darkMeta]) {
      if (!meta) continue;
      if (!meta.hasAttribute('data-default')) {
        meta.setAttribute('data-default', meta.content);
      }
      meta.setAttribute('content', activeCanvas);
    }
  }
  void resolved;
}

export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    typeof window === 'undefined' ? 'system' : readStoredPreference(),
  );
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(getSystemTheme);

  useEffect(() => {
    if (!hasMatchMedia()) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      const next = event.newValue;
      setPreferenceState(next === 'light' || next === 'dark' ? next : 'system');
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const resolvedTheme: ResolvedTheme = preference === 'system' ? systemTheme : preference;

  useEffect(() => {
    applyThemeToDom(preference, resolvedTheme);
  }, [preference, resolvedTheme]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      return;
    }
  }, []);

  return { preference, setPreference };
}
