# Feature folders

**Status:** active. Revised 2026-12-15; see [What this replaced](#what-this-replaced)
**Applies to:** all non-shared UI code

## The decision

A feature's UI lives beside its route, in `src/app/(dashboard)/<feature>/`. Read that folder and you have read the feature's screens:

```
src/app/(dashboard)/parts/
  page.tsx                 server component: preloads, then renders the view
  loading.tsx              skeleton shaped like the page
  parts-view.tsx           the client view
  components/              its dialogs, panels and tables
  use-part-deep-link.ts    its hooks
  initial-requests.ts      the URLs the page preloads and the view fetches
  parts-types.ts           its types
  *.test.ts(x)             tests, beside what they test
```

Next.js allows this. A folder under `src/app/` becomes a URL only when it holds a `page.tsx` or a `route.ts`, so every other file in it is private to the app.

Two rules keep this from becoming one large tree.

**`page.tsx` stays thin.** It is a server component that resolves params, preloads what the view fetches on mount, and renders the view. The substance is in `<feature>-view.tsx` and `components/`.

**A route folder's contents are private to it.** Nothing outside imports from it:

```ts
// in src/app/(dashboard)/search/search-results.tsx
import { priorityVariants } from "@/app/(dashboard)/ecos/constants"; // no
import { STATUS_TONES } from "@/components/ui/status-badge"; // yes
```

When a second route needs something, it has stopped belonging to the first, and it moves out:

| What it is                                              | Where it goes                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------------- |
| UI that two or more routes render                       | `src/components/<domain>/` (`vault/`, `approvals/`, `share/`, `projects/`) |
| A primitive any feature could use                       | `src/components/ui/`                                                       |
| A hook two or more routes use                           | `src/hooks/`                                                               |
| Logic with no UI, or anything a route handler also uses | `src/lib/`                                                                 |
| App chrome                                              | `src/components/layout/`                                                   |

There are no `index.ts` barrels. Inside a route folder, import the file you mean.

## What the linter checks

`npm run lint:conventions` enforces the second rule as `cross-route-import`:

- A file may import from its own folder and anything beneath it.
- It may import a file, or from a `components/` or `hooks/` folder, that sits in any folder above it. `admin/users/layout.tsx` importing `../admin-gate` is fine.
- It may not import from a folder beside it, or beside one of its ancestors. `admin/users/` and `admin/roles/` are separate route folders. So are `projects/` and `admin/projects/`.
- Code outside `src/app/` may not import from inside it at all. Shared code must not depend on a route.
- Route handlers follow the same rule: `api/files/` does not import from `api/parts/`. What both need goes in `src/lib/`.
- Tests are exempt. A suite such as `api/tenant-isolation.test.ts` exists to drive many routes at once.

The fix for a violation is to move the file, never to suppress the rule.

## The vault is not an exception

The vault's components are in `src/components/vault/` and its hooks in `src/hooks/vault/`, not beside `src/app/(dashboard)/vault/`. That is the rule applied: the public share viewer in `src/app/share/[token]/` renders vault components too, so two routes share them.

## What this replaced

From 2026-08-04 this document said feature code lives in `src/features/<feature>/` behind an `index.ts` barrel, with only thin route files in `src/app/`. It wanted two things: one folder that tells you about one feature, and features that do not reach into each other.

It was revised on 2026-12-15, after the owner left the call to engineering. Four months on:

- **`src/features/` did not exist.** Every feature built in that time, including the change log and lead times, went beside its route. The move was item 3 of the hardening plan and had not started.
- **Both goals were already met another way.** Each feature's views sat beside its route, and exactly one import in the codebase crossed from one route folder into another.
- **The move had a cost and no remaining benefit.** It was a repository-wide file move in a working tree that several people and agents commit to at once, and both lint baselines are keyed by file path.
- **A feature would still have been in two places.** Next.js owns `src/app/`, so `src/features/` could never hold the route files. The old decision accepted that seam; colocating removes it.

The barrel was the old decision's seam between features. `cross-route-import` checks the same boundary directly.

## Consequences

- A new feature starts as `src/app/(dashboard)/<name>/` with a thin `page.tsx`, a `loading.tsx` and a `<name>-view.tsx`.
- "Is this shared?" is answered by who imports it. The linter asks the first time a second route reaches for it.
- When a route folder grows, split by job inside it: a `components/` folder, one hook per concern, a types file. `parts/`, `boms/` and `search/` are the references.
