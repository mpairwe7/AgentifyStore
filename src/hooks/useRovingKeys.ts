import { useRef, type KeyboardEvent } from 'react';

export function useRovingKeys<T extends string>(
  keys: readonly T[],
  onSelect: (key: T) => void,
  orientation: 'horizontal' | 'both' = 'horizontal',
) {
  const itemRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});

  const registerRef = (key: T) => (el: HTMLButtonElement | null) => {
    itemRefs.current[key] = el;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (keys.length === 0) return;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || (orientation === 'both' && event.key === 'ArrowDown')) {
      nextIndex = (currentIndex + 1) % keys.length;
    } else if (event.key === 'ArrowLeft' || (orientation === 'both' && event.key === 'ArrowUp')) {
      nextIndex = (currentIndex - 1 + keys.length) % keys.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = keys.length - 1;
    }
    if (nextIndex === null) return;
    const nextKey = keys[nextIndex];
    if (nextKey === undefined) return;
    event.preventDefault();
    onSelect(nextKey);
    itemRefs.current[nextKey]?.focus();
  };

  return { registerRef, handleKeyDown };
}
