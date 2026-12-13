# Design system

Status: **Theme A "Professional Enterprise" is the production theme** (selected 2026-12-07). The real app sets `data-theme="a"` and uses A's layout recipe. The other four themes remain as token sets and recipes for the `/themes` preview and for future white-label branding; no production page uses them.

## Principles

1. **Tokens, not values.** Components use semantic tokens (`bg-card`, `text-muted-foreground`, `h-(--control-h)`). Raw colours and ad-hoc sizes are not allowed in components.
2. **Same purpose, same size.** Every primary button, input and select of a given size shares one height token.
3. **Data honesty.** Missing values render as "—". Mock data carries a visible badge. Provider-specific metrics show their definition.
4. **Phone is its own layout.** Card rows, bottom sheets and bottom navigation, not a scaled-down desktop.

## Tokens (`src/app/globals.css`)

| Group | Tokens |
|---|---|
| Surfaces | `background`, `card`, `popover`, `muted`, `secondary`, `accent` (+ `-foreground`) |
| Lines | `border`, `input`, `ring` |
| Brand | `primary`, `primary-foreground`, `link` |
| Navigation | `sidebar`, `sidebar-foreground`, `sidebar-muted`, `sidebar-accent`, `sidebar-accent-foreground`, `sidebar-border` |
| Status | `good`, `warning`, `serious`, `critical`, `destructive` — always paired with a text label |
| Charts | `chart-1` … `chart-5`, fixed order, separate light and dark steps |
| Shape | `--radius` (derives `sm`, `md`, `lg`, `xl`), `--card-shadow` |
| Density | `--control-h-sm`, `--control-h`, `--control-h-lg`, `--row-h`, `--card-pad` |
| Type | `--font-family`, root `font-size` |

Each theme sets these under `[data-theme="x"]` and `[data-theme="x"].dark`.

## Sizes

| Size | Buttons, inputs, selects | Use |
|---|---|---|
| `sm` | `--control-h-sm` | Table toolbars, inline controls |
| `default` | `--control-h` | Forms and page actions |
| `lg` | `--control-h-lg` | Auth forms, hero search |

Login and registration use `lg` for every field and for the submit button.

## Components (`src/components/ui`)

| File | Components |
|---|---|
| `button.tsx` | Button: default, outline, secondary, ghost, destructive, link × sm, default, lg, icon, icon-sm |
| `form.tsx` | Input, Textarea, NativeSelect, Label, Checkbox, Switch, Field |
| `display.tsx` | Card family, Badge (8 tones), Skeleton, Progress |
| `overlays.tsx` | Sheet (left, right, bottom), Popover, Hint (tooltip, also opens on tap), DropdownMenu, Tabs (pill, underline) |

Shared since Stage 8: `ConfirmButton` (`components/ui/confirm.tsx`) for every destructive action — the first press asks in place, the second acts. Not built: Dialog, RadioGroup, Toast, Combobox, and one shared data table (the admin `DataTable`, the keyword table and the list / export tables are separate components with the same tokens).

## Data table behaviour (keyword ideas)

- **Resize:** each header has a handle on its right edge (`role="separator"`, focusable). Drag it, or use the left and right arrow keys; double-click resets. Widths are clamped to 64–640 px.
- **Reorder:** the Columns panel lists columns in order with a checkbox and move-earlier / move-later buttons (works with keyboard and touch); headers can also be dragged with a mouse. Reset restores the theme's defaults.
- **Long pages:** above 60 rows only the rows near the viewport are rendered, with spacer rows keeping the scroll height; `aria-rowcount` and `aria-rowindex` keep the position announced. Page sizes: 10–500.
- **Preferences** (columns, order, widths, density, page size) are stored in the browser (`localStorage`), in the real app only.
- **Slow actions** (exports) show a persistent status line with a dismiss button; destructive actions ask once more inline before acting.
- Do not put a visually hidden (`sr-only`) element inside a horizontally scrolling table: it widens the page on phones. Use `aria-label` on the cell.

## Theme recipes (`src/themes/registry.ts`)

| | A Enterprise | B Analytics | C Modern SaaS | D Beginner | E Hybrid |
|---|---|---|---|---|---|
| Navigation | Light grouped sidebar | Top bar + report tabs | Inset sidebar | Simple sidebar | Dark grouped sidebar |
| Phone navigation | Drawer | Drawer | Drawer | Bottom tab bar | Bottom tab bar |
| Filters (desktop) | Dropdown bar | Dropdown bar | Side sheet | One-tap presets + sheet | Dropdown bar |
| Filters (phone) | Bottom sheet in every theme |
| Groups | Side panel | Side panel | Sheet | Sheet | Side panel |
| Overview | Metric cards | Dense metric strip | Bento | Plain-language guided | Verdict + grid |
| Phone table | Scroll, sticky keyword | Scroll, sticky keyword | Card rows | Card rows | Card rows |
| Density | Comfortable | Compact, grid lines | Comfortable | Large | Comfortable |
| Font / base size | Inter 16 | IBM Plex Sans 14 | Geist 16 | Nunito Sans 17 | Manrope 16 |
| Radius | 8 | 3 | 10 | 14 | 10 |

## Colour modes

Light, dark and system. Dark values are chosen per theme, not inverted.

## Accessibility

- Visible focus ring on every interactive element.
- Icon-only buttons have accessible names; sortable headers expose `aria-sort`.
- Status is never colour-only (label or icon accompanies it).
- Touch targets are at least 36px, 44px in Theme D.
- `prefers-reduced-motion` disables animation.
- Checked in Stage 7: dark-mode contrast of heading, link and muted text (4.5:1), keyboard use of search and lists, visible focus. Not done: a contrast audit of every token pair and a screen-reader pass.

## Branding

Logo, brand colour, radius and font are tokens, so admin-configurable branding can write token overrides without component changes. This is not built: the name and logo are set in code.
