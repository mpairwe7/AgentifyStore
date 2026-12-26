import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const dialogStack: symbol[] = [];
let previousBodyOverflow = '';

function setShellInert(locked: boolean): void {
  const shell = document.getElementById('app-shell');
  if (!shell) return;
  if (locked) {
    shell.setAttribute('inert', '');
  } else {
    shell.removeAttribute('inert');
  }
}

export function useDialogFocus(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  options: { readonly initialFocusRef?: RefObject<HTMLElement | null>; readonly closeDisabled?: boolean } = {},
): void {
  const { initialFocusRef, closeDisabled = false } = options;
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);
  onCloseRef.current = onClose;
  closeDisabledRef.current = closeDisabled;

  useEffect(() => {
    if (!open) return;
    const token = Symbol('dialog');
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const container = containerRef.current;

    dialogStack.push(token);
    if (dialogStack.length === 1) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      setShellInert(true);
    }

    const focusTarget =
      initialFocusRef?.current ??
      container?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
      container;
    focusTarget?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== token) return;

      if (event.key === 'Escape') {
        if (!closeDisabledRef.current) {
          event.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== 'Tab' || !container) return;
      const focusables = [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
        (el) =>
          el.offsetParent !== null ||
          getComputedStyle(el).position === 'fixed' ||
          el === document.activeElement,
      );
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;

      if (event.shiftKey) {
        if (
          document.activeElement === container ||
          document.activeElement === first ||
          !container.contains(document.activeElement)
        ) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !container.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      const idx = dialogStack.indexOf(token);
      if (idx !== -1) dialogStack.splice(idx, 1);
      if (dialogStack.length === 0) {
        document.body.style.overflow = previousBodyOverflow;
        setShellInert(false);
        if (previousFocus && document.contains(previousFocus)) {
          previousFocus.focus();
        } else {
          document.getElementById('main-content')?.focus();
        }
      }
    };
  }, [open, containerRef, initialFocusRef]);
}
