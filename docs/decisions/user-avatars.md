# A profile picture is a private object behind a stable address

**Status:** active
**Decided:** 2026-12-15
**Applies to:** `src/lib/avatars.ts`, `src/lib/workspace-logo.ts`, `src/lib/avatar-image.ts`, `/api/avatars`, `/api/avatars/[name]`, `/api/profile/avatar`, `AvatarProvider`, `UserAvatar`

## The rule

1. **Stored once, re-encoded.** `tenant_users.avatarKey` names one object in the
   private `vault` bucket: `{tenantId}/avatars/{tenantUserId}-{timestamp}.webp`.
   The upload itself is never stored. `renderAvatar` turns it into a 256px
   square WebP with no metadata, on white.
2. **Served by the app, at an address that does not change.** The browser loads
   `GET /api/avatars/{tenantUserId}-{timestamp}`. The route builds the key from
   the caller's own tenant and that name, and answers with
   `Cache-Control: private, max-age=31536000, immutable`. A new upload is a new
   name, so nothing ever has to be invalidated. The address deliberately has
   no `.webp` on it: `src/proxy.ts` skips the session refresh for a path that
   ends in an image extension.
3. **One list of who has a picture.** `GET /api/avatars` returns
   `{ [tenantUserId]: url }` for the workspace. `AvatarProvider` fetches it once
   and `UserAvatar` looks the id up.
4. **A person is drawn with `UserAvatar`.** Pass the `tenant_users` id and the
   name. Do not compose `Avatar` and `AvatarFallback` by hand for a person, and
   do not add `avatarKey` to an endpoint's join so that one screen can show it.

## Why not a signed URL, the way thumbnails work

Part, BOM and vendor thumbnails are signed on every read, with a 300-second
expiry. That suits a picture that appears on the one page that just fetched it.

A face is different: it is in the header on every page, and in lists that
refresh themselves over realtime. A signed URL is a different string each time
it is issued, so every refresh would download every face again, and one held
longer than five minutes (the header's, in a tab left open) would stop loading.
A stable address is cached by the browser once, for good.

## Why not a public bucket

It would be the least code: a public URL, served from the CDN, no route. It
would also be the first thing in this app that can be read without a session.
The picture is of a person, and the address would keep working for anyone it
was ever shown to, after they left and after the person replaced it.

The cost of keeping it private is one function call per face per browser, the
first time that browser sees it. The stored file is a few kilobytes and the
response is never asked for again, so the cost does not grow with use.

## Why a list, and not a column on every query

People reach the screen through a dozen different joins
(`author:tenant_users(fullName)`, `actor:...`, the board's people list). Adding
the picture to each would mean a dozen edits now, one more for every screen
added later, and a screen that forgot would silently show initials.

Every one of those rows already carries the person's id. So the picture is
looked up by id on the client, from one list that is small (only people who
have a picture are in it) and fetched once per page load. The dashboard layout
preloads it, and hands over the signed-in person's own picture with the page,
so the header never draws initials first.

The list is refreshed when a tab that has been open for ten minutes is looked
at again. It is never polled.

## What follows from this

- **A new screen that shows a person** uses `UserAvatar` and gets pictures for
  free. It needs the person's id in its data, nothing else.
- **Everyone in a workspace can see every picture in it**, including the
  picture of someone who has since been removed: their name still stands on
  what they wrote, and so does their face. Nobody outside the workspace can.
- **Only the person can set or clear their own picture.** `/api/profile/avatar`
  takes no id. If an admin ever needs to remove someone else's, that is a new
  route with a permission, not a parameter on this one.
- **The crop is automatic** (sharp's `attention` strategy, which favours skin
  tones and detail). There is no cropping tool. If people ask for one, it
  belongs on the profile page, before the upload; the server side does not
  change.
- **Replacing or clearing a picture deletes the old object.** A browser that
  cached the old address keeps showing it only where a page still names it,
  which no page does after its next load.

## Switching on

The feature needs `migration-069-user-avatars.sql`, which is live (confirmed
by `npm run probe:schema` on 2026-12-15). The temporary `available` switch the
app shipped with, which hid the feature until the column existed, has been
removed: a workspace on this database always has `avatarKey`.

## A workspace's logo works the same way

`tenants.logoKey` (`migration-080-workspace-logo.sql`) names one object,
`{tenantId}/logo/logo-{timestamp}.webp`, served at
`GET /api/workspace-logo/logo-{timestamp}` with the same year-long private
cache. The differences are the ones a logo needs:

- **Set by an admin, not by a person.** `/api/settings/logo` is gated on
  `ADMIN_SETTINGS`, like the rest of the workspace's settings.
- **Never cropped.** `renderWorkspaceLogo` fits the whole image inside the
  square with a margin; a wordmark cut to its middle letters is worse than
  none.
- **No list.** There is one logo per workspace, so the dashboard layout reads
  it off the session's tenant row and hands it down with `TenantProvider`.
  `WorkspaceLogo` draws it: a rounded square, so a workspace never reads as a
  person.
- **Offered only once the column exists.** The settings page shows the upload
  only when the tenant row has `logoKey`, so the feature switches itself on
  when migration 080 is pasted.
