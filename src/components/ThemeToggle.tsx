import { Monitor, Moon, Sun } from 'lucide-react';
import { useRovingKeys } from '../hooks/useRovingKeys';
import type { ThemePreference } from '../hooks/useTheme';

interface ThemeToggleProps {
  readonly preference: ThemePreference;
  readonly onChange: (next: ThemePreference) => void;
}

const OPTIONS: readonly {
  readonly value: ThemePreference;
  readonly label: string;
  readonly icon: typeof Sun;
}[] = [
  { value: 'light', label: 'Light theme', icon: Sun },
  { value: 'system', label: 'System theme', icon: Monitor },
  { value: 'dark', label: 'Dark theme', icon: Moon },
];

const OPTION_KEYS: readonly ThemePreference[] = ['light', 'system', 'dark'];

export function ThemeToggle({ preference, onChange }: ThemeToggleProps) {
  const { registerRef, handleKeyDown } = useRovingKeys(OPTION_KEYS, onChange, 'both');

  return (
    <div
      role="radiogroup"
      aria-label="Color theme"
      className="inline-flex items-center rounded-lg border border-control-border bg-canvas p-0.5"
    >
      {OPTIONS.map((option, idx) => {
        const Icon = option.icon;
        const checked = preference === option.value;
        return (
          <button
            key={option.value}
            ref={registerRef(option.value)}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={option.label}
            title={option.label}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-md transition-colors duration-[var(--duration-fast)] ${
              checked
                ? 'bg-brand text-brand-on'
                : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
