# GovtMatch Design System Master File

> **LOGIC:** Single source of truth for GovtMatch UI/UX. Combines `ui-ux-pro-max` ("Accessible & Ethical" high-contrast civic portal standards, Density 6/10) with GovtMatch's established brand identity (`AGENTS.md`).

---

**Project:** GovtMatch by CEERAS
**Updated:** 2026-12-31
**Category:** Government Job Discovery & Deterministic Eligibility Platform
**Design Dials:** Density 6/10 (Standard) | Flat UI (Zero Shadows) | Mobile-First

---

## Global Rules

### 1. Color Palette (GovtMatch Brand + WCAG AA 4.5:1+ Contrast)

| Role | Hex | CSS Variable | Notes |
|------|-----|--------------|-------|
| Primary Teal | `#027F81` | `--primary` | Primary actions, active tabs, links, focus rings |
| Primary Dark | `#016567` | `--primary-dark` | Hover/pressed state, high-contrast teal text (`>= 4.5:1` on white) |
| Primary Tint | `#E8F5F4` | `--primary-light` | Subtle active pill/row background |
| Navy Ink | `#102A43` | `--navy` / `--text-primary` | Headings, primary body text |
| Muted Ink | `#64748B` | `--text-secondary` | Secondary labels, captions (use `#475569` on tinted cards for >= 4.5:1) |
| Page Surface | `#F5F8FA` | `--bg-page` | App shell & page background |
| Card Surface | `#FFFFFF` | `--bg-card` | Elevated flat cards, drawers, modals |
| Border | `#E2E8F0` | `--border` | 1px crisp structural borders (replaces box-shadows) |
| Border Strong | `#CBD5E1` | `--border-strong` | Form inputs, interactive card borders |
| Success | `#15803D` | `--success` | Eligible badge, verified status (`--success-bg: #ECFDF5`) |
| Warning | `#B45309` | `--warning` | Closing soon (<= 7d) (`--warning-bg: #FFFBEB`) |
| Error | `#B91C1C` | `--error` | Closes today / Not eligible (`--error-bg: #FEF2F2`) |
| Info | `#0369A1` | `--info` | Upcoming / info notices (`--info-bg: #F0F9FF`) |

**Brand & Surface Constraints:**
- **Zero Shadows:** Never use `box-shadow` on cards, buttons, or nav bars; use `1px solid var(--border)` and subtle surface contrast.
- **Zero Hover Underlines:** Links have `text-decoration: none` in all states; inline links use stronger font weight + `#027F81` / `#016567` and subtle hover background.
- **Zero Emojis:** Use crisp inline SVGs (`stroke-width="2"`, `aria-hidden="true"`) for all UI icons.

### 2. Typography

- **Body & UI Font:** `Inter`, `-apple-system`, `BlinkMacSystemFont`, `'Segoe UI'`, `Roboto`, `sans-serif` (`--font-sans`)
- **Brand Wordmark:** `Aboreto`, `Georgia`, `serif` (`--font-brand`)
- **Tabular Numerals:** Always apply `font-variant-numeric: tabular-nums` to vacancy counts, dates, ages, fees, and dashboard KPI metrics.
- **Mobile Input Floor:** All `<input>`, `<select>`, and `<textarea>` controls MUST use `font-size: 16px` on mobile (`<= 767.98px`) to prevent iOS/Android auto-zoom.

### 3. Spacing, Radii & Touch Targets

| Token | Value | Usage |
|-------|-------|-------|
| `--space-1` | `4px` | Tight badge/icon gaps |
| `--space-2` | `8px` | Minimum gap between adjacent touch targets |
| `--space-3` | `12px` | Compact card padding / mobile gutters |
| `--space-4` | `16px` | Standard section padding |
| `--space-5` | `20px` | Card internal padding |
| `--space-6` | `24px` | Section vertical rhythm |
| `--btn-height-lg` | `44px` | Minimum mobile touch target (`>= 44x44px` for all buttons, icon buttons, tabs, nav items, and chips) |

### 4. Mobile Shell, Viewport & Soft Keyboard Rules

1. **Dynamic Viewport & Safe Areas:**
   - Use `100dvh` for full-height drawers/shells.
   - Apply `padding-bottom: calc(var(--bottomnav-height) + 28px + env(safe-area-inset-bottom, 0px))` on `body.has-bottom-nav > main`, `.app-content`, and `scroll-padding-bottom` on `html` so bottom cards, sticky CTAs, and focused inputs are never covered.
2. **Soft Keyboard Guard (`visualViewport` + focusin/focusout):**
   - Hide `.mobile-bottom-nav` cleanly whenever `html.kb-open` is active (text input focused or `visualViewport` height occluded by keyboard) so the bottom nav never floats above the Android/iOS keyboard.
   - Non-typing selectors (searchable degree/branch/post comboboxes) use `inputmode="none"` or button triggers unless the user explicitly enters search/custom text mode.
3. **Searchable Comboboxes & OS Keyboard Hygiene:**
   - Qualification, degree, branch, and state selectors use accessible custom comboboxes/drawers with `autocomplete="off"`, `autocorrect="off"`, `autocapitalize="none"`, and `spellcheck="false"` on search inputs to prevent OS suggestion chips from hijacking the UI, plus a clean custom-value fallback.
4. **Horizontal Overflow Guard:**
   - Enforce `document.documentElement.scrollWidth <= window.innerWidth` across `375px`, `390px`, and `1280px`. Tables wrap inside responsive scroll containers or stack cleanly on narrow phones; long titles/URLs use `overflow-wrap: anywhere` / `min-width: 0`.
5. **Accessibility & Motion:**
   - Visible `:focus-visible` outline (`2px solid var(--primary)`, `outline-offset: 2px`) on every interactive element.
   - Respect `@media (prefers-reduced-motion: reduce)`.
