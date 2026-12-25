# AgentifyStore Design System

**Mode:** Operate — high-trust, task-first commerce workbench built on December 2026 standards (W3C DTCG 2025.10, WCAG 2.2 AA, W3C APG, mobile-first safe areas, and Core Web Vitals).

## Token Architecture

Canonical token specification: [src/design-system/tokens.dtcg.json](src/design-system/tokens.dtcg.json). Its resolved values are mirrored into CSS custom properties in [src/index.css](src/index.css) and verified for exact parity in [tests/design-system-a11y.test.tsx](tests/design-system-a11y.test.tsx).

1. **Primitive layer:** Neutral slate scale, night surfaces, emerald trust brand, burnt-tangerine negotiation/AP2 accent, crimson danger, typography families (`Rubik`, `Nunito Sans`, `JetBrains Mono`), and motion duration (`150ms`).
2. **Semantic layer:** Paired `light` and `dark` palettes referencing `{primitive.color.*}` aliases, mapped via `color-scheme`, `@media (prefers-color-scheme: dark)`, and explicit `[data-theme="dark" | "light"]`. Zero raw hex colors are permitted in `src/components/*.tsx`, `src/hooks/*.ts`, or `src/App.tsx`.
3. **Component layer:** Minimum touch target (`44px`), high-contrast form borders (`control-border`), primary/AP2 button fills and foregrounds (`brand-on`, `negotiate-on`), and focus rings.

## Verified WCAG 2.2 AA Contrast (0 / 56 Failures)

| Pair | Light Ratio | Dark Ratio | Standard |
|---|---:|---:|---|
| `ink` / `canvas` | `17.06:1` | `18.00:1` | SC 1.4.3 (>= 4.5:1) |
| `ink-subtle` / `surface-muted` | `6.92:1` | `5.71:1` | SC 1.4.3 (>= 4.5:1) |
| `brand-on` / `brand` | `5.48:1` | `5.97:1` | SC 1.4.3 (>= 4.5:1) |
| `brand-ink` / `brand-soft-hover` | `6.78:1` | `6.38:1` | SC 1.4.3 (>= 4.5:1) |
| `negotiate-on` / `negotiate` | `5.18:1` | `8.49:1` | SC 1.4.3 (>= 4.5:1) |
| `negotiate-ink` / `negotiate-soft` | `6.88:1` | `11.83:1` | SC 1.4.3 (>= 4.5:1) |
| `negotiate-ink` / `negotiate-soft-hover` | `6.38:1` | `9.20:1` | SC 1.4.3 (>= 4.5:1) |
| `danger-on` / `danger` | `6.47:1` | `6.79:1` | SC 1.4.3 (>= 4.5:1) |
| `danger-ink` / `danger-soft` | `7.60:1` | `11.77:1` | SC 1.4.3 (>= 4.5:1) |
| `danger-ink` / `danger-soft-hover` | `6.80:1` | `9.38:1` | SC 1.4.3 (>= 4.5:1) |
| `control-border` / `canvas` | `4.55:1` | `7.34:1` | SC 1.4.11 (>= 3.0:1) |
| `code-accent` / `code-bg` | `11.71:1` | `13.23:1` | SC 1.4.3 (>= 4.5:1) |

## Accessibility & Adaptive Modes

- **Color preferences:** Light, Dark, and System via `ThemeToggle` (`localStorage` key `agentifystore:theme`), cross-tab `storage` sync, and inline no-FOUC `<head>` bootstrap updating both `<meta name="theme-color">` tags.
- **High contrast & Forced Colors:** `@media (prefers-contrast: more)` raises divider/control contrast and thickens focus rings to `3px`; `@media (forced-colors: active)` applies system `CanvasText` borders to form controls/dialogs and `Highlight` outlines to active/focused controls.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` collapses `--duration-fast` to `0ms` and disables smooth scroll while preserving instant state feedback.
- **Skip link & landmarks:** First tab stop links directly to `#main-content`. Active dialogs lock body scroll and mark `#app-shell` `inert` via a stacked, ref-counted `useDialogFocus`.
- **W3C APG patterns:** Shared `useRovingKeys` hook drives `ArrowLeft`/`ArrowRight`/`Home`/`End` roving `tabIndex` across `role="tablist"` (`ProtocolInspectorPanel`, `StoreGeneratorPanel`) and `role="radiogroup"` (`ThemeToggle`, `CartDrawer` shipping options). Data tables expose `scope="col"` / `scope="row"`, and focusable scroll containers declare `role="region"` + `aria-label`.
- **Live feedback:** Always-mounted polite `ToastRegion` announcements for cart/comparison mutations, `aria-busy` on concierge log, `role="status"` on Otari connection tests, and labeled phase legends on trace timing bars (SC 1.4.1).

## Responsive & Mobile-First Architecture

- **Safe areas & viewport:** `viewport-fit=cover`, `100dvh`, `overscroll-contain`, and layered `.safe-bottom` padding.
- **Navigation:** Single `<nav aria-label="Workspace views">` docks as a thumb-friendly 5-column bottom bar on mobile/tablet and inline header tabs on desktop (`lg+`, using concise labels until `xl` so `1024px–1280px` headers never crowd). Short labels satisfy WCAG 2.5.3 Label in Name.
- **Store view:** Mobile quick-jump bar scrolls cleanly to `#catalog-pane` or `#concierge-pane` while keeping both panes mounted. Mobile `ThemeToggle` lives in the footer so the sticky header stays single-row on phones.
- **Modals & drawers:** Bottom-sheet rounding and `items-end` alignment on phones, centered dialogs on `sm+`.
- **Touch targets:** Primary controls, icon buttons, inputs, and chips maintain `>= 44x44px` hit areas; inline footer links and card-title text buttons inherit line-height alongside dedicated `44x44px` card actions.
- **Print:** `@media print` resets CSS tokens to light polarity, hides navigation chrome, unclips `[role="dialog"]`, and keeps mandate receipts and cards intact.

## Human-in-the-Loop (HITL) Approval Gate

Irreversible checkout actions pause at `ApprovalGateModal`, displaying exact merchant, item count, savings, authorized integer-cent total, sandbox reversibility note, copyable RFC 8785 SHA-256 quote hash (with clipboard error feedback), payment rail selector, and explicit Sign / Decline controls.
