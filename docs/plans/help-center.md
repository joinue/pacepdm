# Help center: articles at pacepdm.com/help that open inside the app

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** Approved by
the owner on 16 Dec, with the address `pacepdm.com/help`. **Stages 1 and 2 built**
(16 Dec): public pages, search and link checks, then help inside the app
(the panel, the avatar menu, Ctrl-K, links on the screens). All ten topics
written, 43 articles. Next: Stage 3.

<!-- plan-metrics
help-category-files: 10-->

> These numbers are verified by `npm run lint:plans`. `help-category-files`
> counts the article files under `src/lib/help/categories/`, so the first
> article written forces this plan to be updated.

PACE has no help at all today. There is no article, no help link in the app,
and the only way to ask a question is the `mailto:` in
`src/components/marketing/links.ts`. A team evaluating a PDM wants to see how
check-out, revisions and ECOs work before it commits, and a new engineer
in a workspace has nowhere to look except a colleague.

Joinue solved this well, and most of its solution carries over. The goal is
the same: help that is **part of the app**, not a separate site:

- An article opens in a sheet over the screen you are on, and closing it
  leaves you where you were.
- The app's own search (Ctrl-K) finds articles as well as records.
- Every article is written from the code, and tests fail when an app link
  points at an article or heading that no longer exists.
- The same articles are public at `pacepdm.com/help`, where evaluators and
  search engines find them.

Four stages. Stage 1 is the help center itself. Stage 2 is what makes it feel
built in. Stages 3 and 4 keep it true and tell us what is missing.

---

## 1. What carries over from Joinue, and what changes

Joinue's help center is about 12,600 lines in `src/features/help/`. A third
is code and two thirds are articles. The code ports almost unchanged. The
articles are written new.

| Joinue piece                                                       | In PACE                                                                                                                                                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typed article data, not markdown (`types.ts`, `blocks.ts`)         | **Port.** Same block union: `p`, `h2`, `steps`, `list`, `note`, `image`. Drop `nativeText` and the `tv` frame. A small renderer and no unsupported formatting.                           |
| `HelpArticleBody`, `HelpToc`, `HelpLink`                           | **Port** to `src/components/help/`, restyled with PACE tokens. The token lint applies.                                                                                                   |
| Routes `/help`, `/help/[category]`, `/help/[category]/[slug]`      | **Port**, statically generated. Under `src/app/help/`, beside `share/` and `marketing/`, outside the dashboard shell.                                                                    |
| `help.joinue.com` subdomain (`help-host.ts`, proxy rewrite)        | **Skip for now.** PACE already splits apex and `app.`. One more host adds proxy rules and a cookie scope for nothing a reader needs. `pacepdm.com/help` is the canonical address.        |
| In-app `HelpSheetProvider` that catches every `/help/...` link     | **Port.** Mount once in `src/app/(dashboard)/layout.tsx`, render in the existing `Sheet` primitive. This is the "well integrated" part.                                                  |
| `/api/help/articles/...` and `/api/help/search-index` static files | **Port** as `withPublicRoute` GET handlers, listed in the wrapper's docs. Allowed on both hosts in `src/lib/supabase/middleware.ts`, because the sheet fetches from `app.`.              |
| `search/search.ts` (pure, weighted, quotes the matching line)      | **Port unchanged** with its tests. Then feed it into the Ctrl-K palette (Stage 2).                                                                                                       |
| Category icons from lucide                                         | **Change.** PACE draws its own icons (`@/components/icons`); reuse the sidebar's icons for categories that match a section.                                                              |
| `updated.json` + `npm run help:stamp`                              | **Port** (Stage 3). "Updated" dates are never typed.                                                                                                                                     |
| `app-links.test.ts`, `index.test.ts` link checks                   | **Port** in Stage 1. These checks are cheap and they are what keeps the articles honest.                                                                                                 |
| `HelpGlyph` beside a heading                                       | **Port** (Stage 2). One per section at most, where a tooltip is not enough.                                                                                                              |
| Feedback via `analytics_events` + `/api/track`                     | **PACE has neither.** Stage 4 adds one small table, deny-all RLS, written by a public route.                                                                                             |
| "Still need a hand?" opens the in-app feedback form                | **PACE has no feedback form.** Use a prefilled `mailto:` for now; revisit if a support inbox or form appears.                                                                            |
| Pictures from the marketing screenshot set                         | **PACE has no capture script.** Stage 3 adds one that photographs the E2E workspace with Playwright. Articles ship without pictures first; a missing picture is better than a stale one. |

---

## 2. The articles

**All written, 16 Dec** (43 articles in ten topics; the list below was the
proposal, and `src/lib/help/categories/` is the truth). Changes from the
proposal: no effectivity article (nothing visible reads it), a separate
"The Updates feed" article (the Updates page is the change log, not the card
updates), and "What each permission allows" split out of custom roles.
Claims resting on migrations that could not be confirmed live (081: a part's
first release keeps its revision) were left out.

Written from the code, never from memory. Quote each label the way the app
spells it, and leave out anything the source does not show. Voice follows
Joinue's `copy-style.md`, the rules the marketing site already uses: plain
sentences, and no explaining what a PDM is to people who chose one.

Proposed categories, about 40 articles for launch. They follow the sidebar,
so a reader finds help where they found the feature:

| Category              | Articles (first pass)                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Getting started       | Set up a workspace · Invite your team · Your first upload · How files, parts, BOMs and ECOs fit together · Keyboard shortcuts  |
| Vault                 | Upload files and folders · Check out and check in · Revisions and versions · Lifecycle states · The CAD viewer · Folder access |
| Parts and BOMs        | Create a part · Build a BOM · Where-used · Cost and quantity rollups · Import a BOM                                            |
| Changes and approvals | Raise an ECO · Approval groups and workflows · Approve or reject · Effectivity · Self-approval rules                           |
| Releases              | Release a revision · Reopen a released file · Share a release outside your workspace                                           |
| Projects              | The board · Stages and product lines · Weekly updates and reporting                                                            |
| Vendors               | Vendors · Lead times                                                                                                           |
| Workspace admin       | Users and roles · Custom roles · Single sign-on · Lifecycles · Metadata fields · Turning sections on and off · Audit log       |
| Your account          | Profile and picture · Notifications · Signing in                                                                               |
| Troubleshooting       | A file won't open in the viewer · Upload limits and formats · "Checked out by someone else" · Can't see a folder               |

The categories and article titles are a proposal. Section names that differ
between workspaces (sections can be switched off) are written for the
default.

**Who writes them:** Claude, one category per sitting, each checked against
the route and component it describes. The owner reads them as they land.
Content is most of the work, so Stage 1 ships with **Getting started, Vault
and Changes and approvals** and the remaining categories follow.

---

## 3. Stages

### Stage 1: the help center (built 16 Dec)

What is there, for the next person:

- **Data and engine** in `src/lib/help/`: `types.ts` (blocks are `p`, `h2`,
  `steps`, `list`, `note`; no pictures yet), `blocks.ts`, `index.ts` (the
  category order, lookups, the search index), `search/search.ts` (Joinue's
  engine, unchanged). Articles in `categories/*.ts`.
- **UI** in `src/components/help/`: `article-body.tsx` (takes a `renderLink`
  so the Stage 2 sheet can swap articles in place), `help-toc.tsx`,
  `help-search.tsx` (fetches the index with `useFetch` on first focus),
  `help-chrome.tsx`, `help-contact.tsx`.
- **Pages** in `src/app/help/`, inside the marketing shell, prerendered with
  `dynamicParams = false` so an unknown slug is a real 404.
- **Static JSON** at `/api/help/search-index` and
  `/api/help/articles/<category>/<slug>`, both `withPublicRoute`. The wrapper
  now makes its service client on first use, so these never need the key.
- **Proxy:** `src/lib/site-paths.ts` names the public site's pages (marketing,
  legal, help, `sitemap.xml`, `robots.txt`). The apex serves them; `app.`
  redirects them there. On localhost, as with marketing, that redirect has
  nowhere useful to go: preview help with a non-`localhost` host name.
- **`src/app/sitemap.ts` and `robots.ts`**, on `siteOrigin()`
  (`src/lib/site-url.ts`).
- **Tests** (`src/lib/help/index.test.ts`): every inline link and related ref
  resolves, including `#section` anchors; slugs and anchors are unique; no em
  dashes; the popular cap holds. Articles link only to help pages or out of
  the site, because a path into the app sends a signed-out reader to login.
- **Topics written:** Getting started, Vault, Changes and approvals. No
  effectivity article: the fields are stored and nothing visible reads them.

Found while writing, fixed 16 Dec: the shortcuts list now names Ctrl+Enter
in search, and an ECO with an open approval request no longer offers status
buttons the server refuses.

Found while writing the remaining topics. **Fixed 16 Dec:**

- Four Admin Settings were saved and read by nothing. "Maximum Upload Size
  (MB)" and "Allowed File Extensions" are now enforced before every upload
  and new version (`src/lib/upload-limits.ts`, checked in the two upload
  grants); blank means no limit, and the size box no longer defaults to a
  100 MB cap nobody chose. "Require checkout comment" (check-out takes no
  comment) and "Release Number Prefix" (releases are not numbered) are gone.
  No live workspace had stored any of the four.
- The storage-limit upload error sent admins to "the Supabase Storage
  settings". It now says PACE cannot store the file and to write to us.
- The SSO page now shows the Entity ID and ACS URL an identity provider
  needs (`src/lib/saml-service-provider.ts`). **SAML 2.0 is switched off on
  the Supabase project** (its metadata endpoint answers
  `saml_provider_disabled`), so SSO cannot work in production until the
  owner turns it on in Supabase: Authentication, Providers, SAML 2.0.
- Help links no longer prefetch: on `app.` the prefetch was redirected to the
  apex and the browser logged a CORS error on every screen with one.

**Not yet acted on:**

- Some UI strings use em dashes, so the articles describe rather than quote
  them: "Checked — clear the flag" (lead times), "Step 1 — Verify DNS" and
  "Verified — awaiting IdP metadata" (SSO), "PRELIMINARY — NOT FOR
  PRODUCTION", "Image too large — 10 MB max", and a check-in refusal.
- The SSO page shows no ACS URL or entity ID, so an admin cannot tell their
  identity provider what to enter.
- Metadata fields show a "Required" column that the create dialog cannot
  set.
- A permission refusal shows its raw code ("Forbidden: requires
  file.upload"); `troubleshooting/permission-refused` maps the codes to
  labels until the message says the label itself.
- An upload over 5 GB is refused with "Validation failed", not the size.

### Stage 2: built into the app (built 16 Dec)

- **The panel.** `HelpSheetProvider` (`src/components/help/sheet/`), mounted
  in `src/app/(dashboard)/layout.tsx`, catches every plain click on a link to
  `/help/<category>/<article>[#section]` and opens the article in a right-hand
  `Sheet` over the screen. A link inside the panel swaps the article in place,
  with a back control. "Open in the help center" (`data-help-page`, new tab)
  is the one link out. The panel's chunk loads on first open or on a hover
  over a help link. `useOpenHelpArticle()` opens one from code.
- **Avatar menu:** "Help center", beside "Keyboard shortcuts", opens the hub
  in a new tab (the proxy sends `app.` to the apex).
- **Ctrl-K:** a "Help" group of up to three articles after the record
  results, on All only, never ranked against records (`helpRows` in
  `src/lib/search/palette.ts`). Picking one opens the panel; a modified click
  opens the page. Help rows are not kept in the palette's recents. The index
  comes from `useHelpIndex` (`src/hooks/use-help-index.ts`), fetched the first
  time the palette opens; the palette tests stub that hook.
- **Links on screens**, with `HelpArticleLink`: Approvals, the ECO "request
  open" note, Admin Workflows, Approval Groups, Lifecycle, the "Block
  self-approval" setting, and the folder access dialog.
- **`src/lib/help/app-links.test.ts`** fails when any of those names an
  article or heading that does not exist.
- **AGENTS.md** says a change that alters what an article says updates the
  article in the same commit. The rest of the rules live here until Stage 3
  moves them to a decision doc: link a screen to its article with
  `HelpArticleLink`, one per screen or section at most; quote labels as the
  app spells them and leave out what the source does not show; articles link
  only to help pages or out of the site, never to app paths, because they are
  public.

Not done from the original list: links on check-out conflicts (they are
toasts, which take no link) and an optional help link on `EmptyState`. Add
either when an article would answer a question those screens raise.

### Stage 3: keeping it true

1. `updated.json` with a fingerprint of each article's words, plus
   `npm run help:stamp`. A test fails when the words change and the stamp
   does not.
2. A screenshot script: Playwright signs in to the E2E workspace and
   photographs named screens into `public/images/help/`. `shots.test.ts`
   fails on a name with no file. Then add pictures to the articles that need
   them, starting with check-out, the BOM editor and the approval tab.
3. Write `docs/decisions/help-center.md` with the durable rules from this
   plan, then delete this plan.

### Stage 4: hearing from readers

1. Migration: a `help_signals` table (kind, article ref, search text, note,
   created at). **No tenant id and no user id**: it records which article
   failed, not who read it. RLS on, deny-all, added to `probe:rls`.
2. A rate-limited `withPublicRoute` POST to write it. "Was this helpful?"
   under each article, and a record of searches that found nothing.
3. A page in the admin console that only the PACE operator can see. Not a
   tenant's admin page: these are signals about our docs, not about
   anyone's workspace.

---

## 4. Decisions this plan makes

- **One address, `pacepdm.com/help`.** There is no `help.` subdomain. Joinue
  has one for brand reasons, and it costs a proxy rewrite, a redirect table
  and a link component that rewrites URLs. It can be added later without
  changing any article.
- **Articles are TypeScript data, not a CMS and not MDX.** Same reason as
  Joinue: tests can check every link and heading, the renderer stays small,
  and an article changes in the same commit as its feature.
- **Help is public.** Nothing in an article is a workspace's data, and
  evaluators read help before they sign up.
- **No Server Actions.** The sheet reads a static route handler, as the rest
  of the app does.

## 5. Open questions for the owner

1. ~~Address~~: decided 16 Dec, `pacepdm.com/help`. No `help.` subdomain.
2. Where should "Still need a hand?" go: the `mailto:` that exists today, or
   a support address you would rather publish?
3. Are the categories in section 2 right? In particular, should Projects be
   in the public help while its reporting is switched off?
