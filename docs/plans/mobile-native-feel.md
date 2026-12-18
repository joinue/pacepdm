# Mobile: a native feel on phones

**Started:** 2026-12-17 · **Last updated:** 2026-12-18 · **Status:** in progress — the shell, panels and dialogs are done; gestures and checks remain

<!-- plan-metrics
-->

> This plan makes no numeric claims, so its metrics block is empty on purpose.

An audit of the phone experience on 2026-12-17, about swipes and gestures, found
that the app looked like iOS but nothing could be dragged, and that back and
scrolling behaved like a web page. Most of that is now fixed. This file is what
is left, and what to know before picking it up.

## Done (for orientation, not to redo)

| What                                                                                                                                             | Where                                       | Commit    |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- | --------- |
| Back walks the vault: a folder, a file or a flat view pushes an entry; coming out pops it                                                        | `use-vault-navigation.ts`                   | `e912184` |
| The page draws to the screen's edges (`viewportFit: "cover"`); shell, sheets, dialogs and toasts keep clear of the notch and home indicator      | root `layout.tsx`, `app-shell.tsx`          | `e912184` |
| The status bar colour follows the chosen theme                                                                                                   | `theme-provider.tsx`, `lib/theme-color.ts`  | `e912184` |
| Sheets are a Base UI Drawer: a touch drag toward their edge closes them                                                                          | `ui/sheet.tsx`                              | `46a8023` |
| Dialogs are a Base UI Drawer: a pull down closes them (the phone bottom sheet and the centred card)                                              | `ui/dialog.tsx`                             | `ff2903d` |
| A swipe asks before losing typed input, as Esc does                                                                                              | `guardSwipeClose` in `ui/popup-form.ts`     | `ff2903d` |
| Back closes a sheet instead of leaving the page (parts, vendors, projects, lead times, help). The vault and the nav menu opt out (`closeOnBack`) | `hooks/use-close-on-back.ts`                | `70a4f3a` |
| Hover-only controls show on touch screens; no Android tap flash; no drag ghost on a long-pressed vault row                                       | 12 call sites, `ios.css`, `vault-file-list` | `70a4f3a` |
| Below 640px the document scrolls, not `<main>`; the top bar sticks, frosted; sticky table headers stop under it (`--page-sticky-top`)            | `app-shell.tsx`, `ui/table.tsx`             | `35f5ce3` |
| ECO detail tabs flow with the page on a phone instead of scrolling in a fixed box                                                                | `ecos/components/eco-*-tab.tsx`             | `35f5ce3` |

The rules these follow are in [`../decisions/ios-design.md`](../decisions/ios-design.md)
(the frame, and what scrolls where) and in the comments at the top of
`ui/sheet.tsx` and `ui/dialog.tsx` (how the drag is drawn).

## Next, in order

### 1. Check it on real phones

Everything above was verified in desktop Chrome with synthetic touch events and a
390px window, never on a device. Do this before building more on it.

- [ ] CI on `46a8023` (sheets on Drawer) was never confirmed: the wait was
      stopped. Check that it, and the commits after it, deployed.
- [ ] iPhone Safari, and the app added to the home screen: swipe a file detail
      sheet right, pull a dialog down, back-swipe from a vault folder and from an
      open part.
- [ ] In the home-screen app, the status bar is see-through and the top bar sits
      below it; the notch never covers the header in landscape.
- [ ] Safari's toolbars shrink as a long list scrolls; a tap on the status bar
      scrolls to the top.
- [ ] Android Chrome: the back gesture closes a sheet; there is no grey tap flash.
- [ ] A dialog with a typed field: swiping it down asks before closing.

### 2. Android pull-to-refresh: decide

Now the page itself scrolls on a phone, Chrome's own pull-to-refresh is live:
pulling down at the top reloads the whole page. That is the browser's normal
behaviour, but it throws away state (an open filter, a scrolled list) and costs a
full server render. Two choices:

- Keep it: nothing to build.
- Replace it: `overscroll-behavior-y: contain` on the document below 640px, and a
  pull-to-refresh of our own on list pages that calls the view's `refetch()`
  (every list already reads through `useFetch`). More work; better behaviour.

The owner has not chosen. Do not build the second without asking.

### 3. Long-press to select several vault files on a phone

The checkboxes are desktop-only (the table, from 768px), so a phone cannot move,
download or delete several files at once. Selection already lives in
`useVaultBrowser` (`selectedFiles`, `clearSelection`) and the actions in
`hooks/vault/use-bulk-actions.ts`; only the phone list needs a way in and a way to
act.

- A long press (about 450ms, cancelled by any move over ~8px so scrolling still
  works) on a phone row enters selection mode with that file selected; a tap then
  toggles a row instead of opening it.
- A bottom bar, above the home indicator, carries the bulk actions and a count;
  Cancel, Esc or back leaves the mode. Back should go through `useCloseOnBack`.
- Phone rows are draggable only with a fine pointer now (`canDrag` in
  `vault-file-list.tsx`), so a long press no longer starts an iOS drag. Keep it
  that way, or the two will fight.
- iOS also uses a long press for a context menu. Pick one meaning (selection) and
  keep the row's `⋯` menu for single-file actions.

### 4. Swipe a notification to mark it read or delete it

`/notifications` lists rows with only a tap. The API already has what a swipe
needs: `PUT /api/notifications` with `notificationId` marks one read, and
`DELETE /api/notifications?id=` removes one. A left swipe reveals the two actions
(Mail-style); a full swipe does the first one. It must lock to the horizontal axis
after a few pixels, or it fights the page scroll. Apply it optimistically and
roll back the one row on failure, as the perceived-performance rules require.

### 5. Swipe between tabs: think first

The vault's phone detail (Preview / Details) and the ECO detail tabs could swipe
sideways between panels with CSS `scroll-snap`. **But the vault detail is a sheet
that a rightward swipe closes**, so a tab swipe inside it would fight the close.
Either leave tabs alone there, or swipe tabs only leftward from the first panel.
Probably worth it only on the ECO page, which is not a sheet.

### 6. Toasts

Sonner swipes a toast away by default, in directions that depend on its position
(bottom-centre here). Check on a phone that a toast can be flicked down and
sideways; if not, set `swipeDirections` in `ui/sonner.tsx`.

### 7. Loose ends

- **Notch padding missing** on the platform admin shell
  (`app/platform/components/platform-shell.tsx`) and the public share viewer
  (`app/share/[token]/share-viewer-client.tsx`, which also uses `min-h-screen`
  instead of `dvh`).
- **Marketing pages are always dark**, but the status bar colour follows the
  reader's chosen theme, so a light-theme reader on Android gets a pale bar over
  them. `ThemeColorSync` could read a forced theme from the page.
- **A link inside a sheet that navigates away** leaves the sheet's back entry
  behind: back from the new page lands on the old one first, and a second back
  leaves it. Left so on purpose; stepping back then could undo the navigation.

## Decided against (do not build)

- **Swipe in from the screen edge to open the nav menu.** On a phone that edge
  belongs to the system's back gesture (iOS and Android).
- **Swipe to approve or reject.** Approvals are audited and consequential; the
  buttons are the right amount of friction.
- **Swiping away a confirmation** (`AlertDialog`). It is a centred alert on a
  phone too, which iOS does not let you swipe away either.

## Testing on a desktop: what works

- Chrome will not shrink its window below about 760px, above the 640px phone
  breakpoint. Open a popup instead: `window.open(url, "phone", "popup,width=390,height=780")`
  from a real click (a button injected into the page, clicked with the browser
  tool; without a user gesture the popup is blocked). Script it from the opener
  through the returned window; after reloading the opener, reattach with
  `window.open("", "phone")`.
- The app cannot be framed (`frame-ancestors`), so an iframe does not work.
- Synthetic `TouchEvent`s with `new Touch({...})` dispatched on an element inside
  the popup drive Base UI's swipe code faithfully: drag, spring-back, dismissal.
- In a scratch worktree with `node_modules` symlinked in, `next dev` (Turbopack)
  cannot find Next. `next dev --webpack` works. Delete `.next` before committing
  from that worktree, or the pre-commit typecheck trips on `.next/dev/types`.
