# DESIGN.md — GovtMatch by CEERAS

Corporate SaaS design system inspired by Stripe & Linear precision (`VoltAgent/awesome-design-md` structure) tailored to GovtMatch by CEERAS.

## 1. Color Tokens
- **Executive Navy (`--navy`)**: `#0A2540` (primary headings, dark structural surfaces)
- **Brand Teal (`--primary`)**: `#027F81` / Dark Teal `#016567` (CTAs, active states, verified accents)
- **Canvas Background (`--bg-page`)**: `#F4F7FA` (tonal separation without harsh borders)
- **Card Surface (`--bg-card`)**: `#FFFFFF`
- **Subtle Surface (`--bg-subtle`)**: `#F7FAFC`
- **Body Text**: `#172B3A` (primary), `#425466` / `#5B6E82` (secondary)
- **Hairline Divider**: `#E6ECF2` (used sparingly; avoid enclosing cards in heavy 1px boxes)
- **Atmospheric Hero Gradient**: Multi-stop radial teal/navy mesh over `#FFFFFF` -> `#EFF5F8`

## 2. Typography & Numerics
- **Primary Font**: `Inter`, system sans-serif
- **Brand Wordmark**: `Aboreto` uppercase for `CEERAS`
- **Display Scale**: Tight negative tracking (`-0.03em`) on hero and section headings
- **Tabular Figures**: `font-variant-numeric: tabular-nums` enforced on all KPIs, dates, counts, age calculations, pay scales, and INR pricing

## 3. Radii & Elevation
- **Tight Corporate Radii**: `6px` (buttons, badges, inputs), `8px`–`10px` (cards, panels)
- **Surface Hierarchy**: Tonal surface contrast + subtle atmospheric gradients (zero heavy borders, zero drop shadows)

## 4. Layout & Mobile Floor
- `overflow-x: clip` on `html, body` (preserves sticky Master-Detail panes)
- `>= 44px` touch targets and `16px` mobile inputs to prevent iOS zoom
- Responsive breakpoints: `1180px`, `1024px`, `768px`, `600px`, `420px`
