# Session check: verify the token locally

**Status:** active, since 2026-12-18
**Applies to:** `src/proxy.ts` (through `src/lib/supabase/middleware.ts`) and the caller resolver in `src/lib/auth.ts`

## Context

Every page load and every API call checked the sign-in twice with
`supabase.auth.getUser()`: once in the proxy, once in the resolver. Each is a
network call to the Supabase Auth server, about 120 ms from a developer
machine, before the request does any work of its own.

The project signs session tokens with an asymmetric key (ES256; the public key
is at `/auth/v1/.well-known/jwks.json`). A token signed that way can be
verified by anyone holding the public key, without asking the Auth server.

## Decision

Both places call `supabase.auth.getClaims()` instead. It verifies the token's
signature in-process against the public key, which the library fetches once
and keeps for ten minutes per server instance. Measured against a real session
on 2026-12-18: about 110 ms for the first check on a fresh instance (the key
fetch), then about 1 ms with no network call, against about 124 ms for every
`getUser()`.

The resolver maps the verified claims to `AuthCaller` (`callerFromClaims`):
`id` from `sub`, plus `email`, `user_metadata` and `app_metadata`, under the
names Supabase's `User` uses, so callers read them unchanged. SSO
just-in-time sign-up reads the provider from `app_metadata`, which is in the
token.

`getClaims()` still refreshes an expired session before verifying, so the
proxy keeps doing that. If a token is ever signed with the legacy shared
secret, `getClaims()` calls the Auth server on its own; nothing breaks.

## What it gives up

`getUser()` noticed at once a session revoked on the Auth server: signed out
everywhere, password reset, user deleted. A verified token is now trusted until
it expires, an hour by default.

That is accepted because the app's own access check is not the token. The
resolver reads the person's `tenant_users` row on every request, and only an
active one counts, so deactivating or removing someone from a workspace locks
them out on their next request, as before. What can last up to an hour is a
signed-in session for someone whose access was cut only on the Auth side.

## Consequences

- Do not reintroduce `getUser()` on a per-request path. If something needs a
  field that is not in the token, read it where it is needed.
- If the project's signing key is rotated, nothing changes here: the library
  fetches the new public key when it sees a key id it does not hold.
- A future need to revoke sessions immediately (an incident, say) is met by
  shortening the token lifetime in Supabase Auth settings, not by going back to
  `getUser()` everywhere.
