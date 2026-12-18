# The iOS-style design layer

**Status:** active (December 2026)
**Applies to:** every screen, and every new primitive or feature component

## The choice

PACE PDM uses the same iOS-inspired desktop design as the Pace Management Portal, so the two read as one product (with its own accent colour). It is tuned for a desktop screen first: a polished Mac app, not a bouncy phone app.

- **Palette.** Apple neutrals (frame `#E8E8ED`, panel `#F6F6F9`, text `#1D1D1F`, greys `#E5E5EA` / `#D1D1D6` / `#8E8E93` / `#6E6E73`) with one accent. The accent is PDM's own blue (`oklch(0.45 0.18 260)`, lifted in dark), not the Portal's purple: the owner kept the blue on 2026-12-15. The app icon stays Pace purple. The status colours match the Portal's.
- **The frame.** The sidebar and top bar are one continuous grey surface (`bg-frame`). The work sits in a single rounded panel inset into it (`bg-panel`), like macOS Mail. From 640px the panel is the scroll container, so its own corners clip what scrolls under them. The sidebar docks from 1024px and becomes a frosted drawer below that. Below 640px the panel runs edge to edge and the page itself scrolls, as a native app's screen does: the top bar sticks, frosted, and the content scrolls under it. An inner scroller there kept Safari's toolbars from ever shrinking away and made a tap on the status bar do nothing (2026-12-18). Anything sticky inside a page stops at `--page-sticky-top`, set by the app shell: under the top bar on a phone, the top of the panel from 640px.
- **On a phone, a dialog is a sheet.** Below 640px a `Dialog` rises from the bottom edge, as wide as the screen, with its footer buttons side by side at a height a thumb can hit. An `AlertDialog` stays a centred alert. On a touch screen a pop-up does not put the cursor in a field as it opens, because the keyboard would cover half the form before anyone had read it, and while the keyboard is up the pop-up stays in the part of the screen still showing. Menu and dropdown rows are 40px tall under a finger.
- **Few lines.** Things are separated by spacing, background tone and shadow, not borders: no rules under card headers, between list rows, between sidebar sections, or around dialog headers and footers. `Separator` draws nothing and only keeps its place. Cards float on a two-layer shadow (`shadow-soft`).
- **No one-sided colour stripes.** Where a colour means something, tint the whole box (`bg-warning/10`, `bg-primary-tint`). Where a badge already says it, drop the colour.
- **Sentence-case labels**, not tiny tracked capitals (`SectionLabel`).
- **A table that is the page sits flat on the panel** (`<Table variant="flat">`): no card, small grey headers, 48px rows, the first and last columns' text in line with the page title. A card around it was a third layer (frame, panel, card) that added an edge and bought nothing. A table _among other content_ (a sheet's linked parts, a BOM's items) keeps the default and sits in a card. Vendors is the reference page (owner, 2026-12-16). Its header row sticks to the top of the page panel (on a phone, just under the top bar) as the rows scroll under it (owner, 2026-12-16), so a long list never loses its column names. For that the table clips sideways (`overflow-x-clip`) rather than scrolling: a box that scrolls either way would be the header's scroll container instead of the page. The line under the header is a shadow (`shadow-rule`), because a collapsed table leaves a border behind in the first row.
- **Flat tables use fixed column widths** (`table-fixed`, a width on every column but the main one), so columns hold still while a search narrows the rows. Numbers are right-aligned in `tabular-nums`. On a phone, low-priority columns hide (`hidden sm:table-cell`, `hidden md:table-cell`) and the main cell carries the most useful one on a second line.
- **A list page's toolbar is `DataToolbar`**: a fixed-width search, the page's filters, and actions about the list on the right; the create button stays in `PageHeader`. The filter people use most is `FilterSegments`, a segmented control with each choice's count ("Released 862"); counts come from a count endpoint (`/api/parts/counts`), never from tallying a loaded page. Column headers that sort are `TableSortHead`. A list the page holds whole sorts in the browser (`sortRows`); a paged one sorts on the server, or it would sort only the loaded page.
- **Scrollbars are a slim rounded thumb** with no track and no arrow buttons, on every scrolling box: 4px in a 10px lane, a little wider and darker under the pointer. The colours are the `--scrollbar` and `--scrollbar-hover` tokens. Chrome, Edge and Safari draw it from the `::-webkit-scrollbar` rules in `ios.css`; Firefox gets `scrollbar-width: thin` with the same colour. Do not set `scrollbar-width` or `scrollbar-color` on an element: a Chromium browser given either one ignores the `::-webkit-scrollbar` rules for that element and falls back to the square Windows bar with arrows. To hide a bar, use the `no-scrollbar` utility.

## Where it lives

This codebase already keeps design in tokens and primitives, so the layer is spread across the same homes rather than bolted on as an override sheet:

| What                                                                                                                                                        | Where                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Colours, shadows (`shadow-soft`, `shadow-lift`, `shadow-pop`, `shadow-sheet`), radii (`rounded-control`/`card`/`sheet`), curves (`ease-ios`, `ease-spring`) | `src/app/globals.css`                                           |
| Native fields, the open dropdown list (`appearance: base-select`), checkboxes, scrollbars, page and card motion, reduced motion                             | `src/app/ios.css` (element defaults sit in `@layer base`)       |
| Buttons, fields, select, tabs (segmented, sliding thumb), cards, dialogs, sheets, menus, toasts                                                             | each primitive in `src/components/ui/`                          |
| Pop-up form behaviour: focus the first field, Enter saves, Esc asks before discarding typing; on a touch screen, keep clear of the keyboard                 | `src/components/ui/popup-form.ts`, used by `Dialog` and `Sheet` |
| Page-wide form behaviour: no native submit reloads, number fields ignore the wheel, start/end pairs                                                         | `src/components/providers/form-qol.tsx`                         |
| Page fade-up and the one-time card rise                                                                                                                     | `src/hooks/use-page-motion.ts`                                  |

Undoing it is a revert of the commit that introduced it, not deleting a stylesheet.

## Rules for new work

- Compose from the primitives. A new bordered box is almost always wrong: reach for `bg-card shadow-soft rounded-card` (a panel) or `bg-fill rounded-lg` (an inset group).
- Give a dialog its width as `sm:max-w-…` and put its buttons in `DialogFooter`; the phone layout then comes from the primitive. A bare `max-w-…` does nothing from 640px up, where the primitive's own `sm:max-w-sm` still applies. Do not add `autoFocus` to a field in a dialog or sheet: the first field is focused for you, where a keyboard will not get in the way.
- Motion is 160 to 420ms on `ease-ios`; `ease-spring` only for things that pop (menus, checkmarks, the theme knob). `prefers-reduced-motion` switches it all off in `ios.css`; keep it that way.
- Something that opens in place (a stored entry, earlier replies, a BOM's affected items) is a `Collapsible` from `src/components/ui/collapsible.tsx`: the panel unrolls and rolls back up, and its `DisclosureChevron` turns a quarter. Never swap a right chevron for a down one, and never mount the content in one frame. A tree row revealed by expanding its parent takes `animate-disclosure-in` as it mounts; rows already on screen stay still.
- Entrance animations use fill-mode `backwards`, never `both`: a transform held after an animation breaks `position: fixed` children.
- Element defaults for raw `<input>`/`<select>` belong in `@layer base` inside `:where()`, so a component that reserves room for an icon keeps its padding.
- Pairs of start/end fields get matching ids (`…-start`/`…-end`, `…-from`/`…-to`) and `form-qol.tsx` keeps them consistent.
- A field that is a calendar day goes through `src/lib/local-date.ts`. `new Date("2026-12-15")` and `toISOString().slice(0, 10)` are UTC, which in Arizona is the wrong day after 5pm.

## Alternatives rejected

- **A removable override stylesheet loaded last**, as the portal does. The portal has hand-written CSS to override; this app has Tailwind utilities in cascade layers, so an unlayered override sheet would outrank every call site's layout classes, and the hex colours it needs are banned outside `globals.css` by `lint:tokens`.
