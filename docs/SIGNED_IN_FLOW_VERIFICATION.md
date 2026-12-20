# Signed-in navigation and dashboard verification

Date: 2026-12-10. Scope: buyer, creator and admin navigation, dashboard loading, account changes and sign-out after the UI redesign.

## Account model and preserved boundaries

JAMLY uses unified active accounts: buyer and creator workspaces are available to both account types. A buyer seeing publishing or the creator workspace is expected behavior. Header and drawer links use the existing server-confirmed account state. Admin navigation additionally requires admin membership; admin layouts and API handlers retain their server-side checks.

JAM Match, its routes, matching configuration and database structures are outside this change. The prepared authorization migrations remain unapplied. The repository's live smoke scripts were not used because they create/reset accounts, grant permissions, change records and send invitations. Live verification uses existing accounts through the normal sign-in interface.

## Regressions found and fixed

| Finding | Change |
| --- | --- |
| Orders/Favorites targets mount after async dashboard loading, so a cold hash navigation can miss its destination. | Buyer dashboard waits for the ready state, then honors only its existing `#orders` / `#favorites` target in a cancellable animation frame. |
| Dashboard caching was keyed only by workspace and displayed before authenticating its owner; mounted dashboards did not clear on sign-out or account changes. | Cache keys include authenticated user and workspace; cache reads follow identity validation. Auth events immediately clear prior private state and invalidate delayed profile/data/error responses. Same-account caching and the existing demo behavior are preserved. |
| An in-flight account lookup could finish after an account change or sign-out and restore the previous identity/admin navigation. | Account refresh work is scoped to the current auth generation; pending older work cannot replace the current identity. Permission truth remains `/api/account/status`. |
| Admin content could remain mounted after sign-out because the server layout was not automatically re-evaluated. | A client boundary hides the previously authorized admin subtree on identity changes and defers a router refresh to re-run the existing server gate. The boundary is keyed by the server-authenticated user. |

These are client lifecycle/navigation corrections. Order transitions, publishing operations, payments, admin capabilities and database authorization rules are unchanged.

## Verification record

Live buyer/creator/admin checks are pending an observable existing signed-in session. The preview began signed out; the sign-in form has been opened for the user. After the user reported the buyer session ready, a fresh buyer dashboard still rendered the anonymous guard, and browser control of the original sign-in tab timed out. Browser/URL clarification is pending; the ready message alone is not treated as a live verification pass. No password or session token is stored in this document.

| Flow | Live result |
| --- | --- |
| Anonymous buyer/creator dashboard access | Pass: both render the signed-out guard without order/listing data |
| Anonymous `/admin` access | Pass: redirects to `/auth/sign-in?next=%2Fadmin`; console is not rendered |
| Buyer: desktop/mobile menu, dashboard, Orders/Favorites cold links, own order detail, profile/settings, sign-out | Pending account sign-in |
| Creator: workspace, own listings, edit route, requests/order detail, profile, sign-out | Pending account sign-in |
| Admin: conditional menu entry, overview/tabs, permitted admin sections, sign-out | Pending account sign-in |
| Non-admin direct admin destination | Pending account sign-in |
| Sign-out/account change with private data already loaded | Automated lifecycle regressions added; live session pending |

Automated tests exercise the actual hooks/components with controlled auth, lifecycle, data-client and routing boundaries. They do not use real credentials, connect to a database, send messages or apply migrations. They are distinct from the pending live signed-in checks above.

| Automated check | Result |
| --- | --- |
| Existing unit/source checks | 58 pass, including both existing JAM Match checks |
| Existing authorization route and email MIME tests | 19 pass |
| Actual account-hook lifecycle regressions | 12 pass; 11 fail when run against the previous hook |
| Actual buyer/creator dashboard-hook lifecycle regressions | 8 pass |
| Actual admin boundary/server-layout checks | 9 pass |
| Actual header, drawer and admin navigation checks | 12 pass: EN/TR, buyer/creator modes, anonymous/restricted accounts, confirmed admin membership, sign-out wiring and all seven admin capability models |
| Total | **118 pass**, zero failures |
| Production Webpack build, ESLint, separate TypeScript check, diff whitespace check | Pass |

`npm test` now includes all compiled `*.test.js` files so the new regressions run by default. This session executed that exact package script using the temporary Node runtime and the same local binary PATH npm normally supplies; no project dependency or lockfile changed. Production build: `next build --webpack`. Lint: `eslint .`. Type-check: `tsc --noEmit`.

The rebuilt localhost preview was inspected through the browser. Anonymous dashboard screenshots are under ignored `outputs/ui-review/buyer-signed-out.jpg` and `creator-signed-out.jpg`. No authenticated dashboard screenshot or live signed-in pass is claimed. File hashes verified 74 protected migration/API/server/matching/catalogue files without changes from this follow-up; migrations were not executed.

## Modified files

- `src/app/dashboard/buyer/page.tsx`: ready-state hash navigation.
- `src/lib/use-dashboard-data.ts`: identity-scoped cache and auth lifecycle handling.
- `src/lib/use-current-account.ts`: identity-scoped account refreshes.
- `src/app/admin/layout.tsx`: wraps the existing server-authorized subtree.
- `src/components/admin/admin-session-boundary.tsx`: hides retired admin content and rechecks the server gate.
- `tests/current-account-session.test.ts`, `dashboard-session.test.ts`, `admin-session-boundary.test.ts`, `navigation-permissions.test.ts`: lifecycle, permissions and navigation regressions.
- `package.json`: test discovery includes all compiled test files; dependencies unchanged.
- This verification record and the corresponding reference in `docs/UI_DESIGN_SYSTEM.md`.

## Remaining limits

Live role checks require the user's existing test sessions. Creating users, resetting passwords or granting admin privileges is not part of this verification. Paid checkout, order state changes, content moderation, publishing edits and outgoing messages are not exercised by a navigation/dashboard read-through.
