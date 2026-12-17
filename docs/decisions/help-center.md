# The help center is typed data, public at one address, and checked by tests

**Status:** active
**Decided:** 2026-12-16
**Applies to:** `src/lib/help/`, `src/components/help/`, `src/app/help/`, `/api/help/*`, `public/images/help/`, `scripts/help-shots.mjs`, `help_signals`, `src/app/platform/help/`

## The rule

Help articles are TypeScript data in `src/lib/help/categories/`, one file per
topic, rendered by one small component. They are public at
`pacepdm.com/help`, and the same articles open inside the app in a panel over
the screen. Tests fail when an article links to something that does not
exist, when its words change and its date does not, and when it shows a
picture nobody took.

## Writing an article

- **Written from the code, never from memory.** Check each claim against the
  route and component it describes. Quote labels the way the app spells them
  ("Check Out", "Change status"), and leave out anything the source does not
  show. A claim that rests on a migration nobody has confirmed is live stays
  out.
- **A change that alters what an article says updates the article in the same
  commit** (AGENTS.md). The pre-commit hook re-dates it (`npm run help:stamp`),
  and `stamps.test.ts` fails a commit that skipped the hook.
- **Voice** follows the marketing site's rules: plain sentences, no em dashes
  (a test checks), and no explaining what a PDM is to people who chose one.
- **Links** go to help pages or out of the site, never to app paths. Help is
  public, and an app path sends a signed-out reader to the login page. Inline
  links are `[label](href)`; `index.test.ts` resolves every one, `#section`
  anchors included.
- **Blocks** are `p`, `h2`, `steps`, `list`, `note` and `image`. There is no
  other formatting, so nothing renders that nobody styled.

## Dates

An article's "Updated" date is never typed. `src/lib/help/updated.json` holds,
per article, the date and a fingerprint of its title, summary and prose.
`npm run help:stamp` re-dates exactly the articles whose fingerprint changed,
and the pre-commit hook runs it for any commit that touches an article, so a
date is never forgotten.
Keywords, related links and pictures are not in the fingerprint: retaking a
screenshot says nothing about whether the words are still true.

## Pictures

- Every picture is taken by `npm run help:shots` (`scripts/help-shots.mjs`),
  which signs in to the E2E test workspace on the deployed app, opens named
  screens, and crops each to the part the article is about. One command
  redraws them all when the app changes its look. Nobody keeps screenshots
  current by hand.
- The script only reads. It opens menus and tabs but clicks nothing that
  changes a record. It photographs the review set in the test workspace
  (folder "UX review 1216", BOM "RVW-2000 bracket assembly", ECO-0011).
- It writes each PNG's size to `src/lib/help/shots.json`, so the page reserves
  the picture's space before it loads. `shots.test.ts` fails on a picture
  with no file, a size that does not match, an `alt` that is not a sentence,
  and a file no article shows.
- A new picture: add a shot to `SHOTS` in the script, run
  `npm run help:shots -- <name>`, look at the PNG, then add an `image` block.
  Prefer no picture to a stale one.

## Hearing from readers

- "Was this helpful?" sits under every article, on the public page and in
  the in-app help panel. Yes is
  one click; No asks what was missing, and the note is optional. A search in
  the help center that finds nothing is reported once it has sat unchanged
  for two seconds, as a beacon, so it never shows the reader an error.
- Both go to `POST /api/help/signals`, a public route that rate-limits by IP
  and accepts only an article that exists. Rows land in `help_signals`
  (migration 087): **no tenant, no user, no IP**. The question is which
  article failed, not who read it. Keep it that way; a column that names a
  person turns this into tracking.
- The platform admin portal's "Help feedback" page (`/platform/help`, on
  admin.<domain>) shows them: per article, Yes and No counts with the notes,
  and the searches that found nothing, most asked first. It is not a
  workspace admin page. Only the sign-in emails in `PACE_OPERATOR_EMAILS`
  can open it; to anyone else it is a 404.

## Inside the app

- `HelpSheetProvider` (mounted in the dashboard layout) catches a plain click
  on any `/help/<category>/<article>` link and opens the article in a panel.
  `useOpenHelpArticle()` opens one from code.
- **Where help sits**, so a team can learn PACE without anyone showing them:
  - A "?" (`HelpButton`) after every page title, through `PageHeader`'s
    `help` slot, opening the article for that page.
  - A "?" beside the title of the dialogs people stall in: Upload, Check In,
    Change Lifecycle State, Start a revision, New Part, New bill of materials,
    Add item, Import build list, New ECO, Invite User, Report an issue.
  - A "How this works" `HelpArticleLink` in each list's "nothing here yet"
    empty state (`EmptyState`'s `help` slot), and in an empty vault folder.
  - On Home, each Getting started step has its own "?", and the card links
    to how files, parts, BOMs, ECOs and releases fit together.
  - Inside a sentence (a setting, a note), a `HelpArticleLink`.

  One "?" per title at most. A new page or a new hard dialog gets one.

- The panel opens over a dialog and closing it gives the dialog back with
  what was typed (checked signed in, 17 Dec).
- `app-links.test.ts` fails when any of these names an article or heading
  that does not exist, including an `article: "..."` in data.
- Ctrl-K shows up to three help articles after the record results, never
  ranked against records.

## Alternatives rejected

- **A CMS or MDX.** Tests could not check every link and heading, the
  renderer would grow to cover formatting, and an article could not change in
  the same commit as its feature.
- **A `help.` subdomain.** It costs a proxy rewrite, a redirect table and a
  link component that rewrites URLs, for nothing a reader needs. It can be
  added later without changing any article.
- **Help behind sign-in.** Nothing in an article is a workspace's data, and
  people evaluating PACE read help before they sign up.
- **Screenshots taken by hand.** They go stale silently and nobody retakes
  them.

## Consequences

- A feature change that alters an article ships with the article, its new
  date, and (if the screen it shows changed) a retaken picture.
- Removing or renaming a heading that a screen links to fails
  `app-links.test.ts` until the link is updated.
- Renaming or deleting one of the review records breaks the shot that needs
  it, by name. Update `scripts/help-shots.mjs` to the new record.
