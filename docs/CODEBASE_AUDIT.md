# JAMLY codebase audit

Audit date: 2026-12-10 (Europe/Istanbul)

Source revision: `c6df707d62d75e30acc491f51ae37ed5f6c7ac30`

Companion documents: [Feature status](FEATURE_STATUS.md), [Development roadmap](DEVELOPMENT_ROADMAP.md)

## Executive assessment

JAMLY has a substantial implemented foundation: a Next.js marketplace, creator storefronts, buyer/creator dashboards, three-tier beat licensing, audio previews, Supabase authentication and messaging, a collaboration workspace, early access, moderation, badges, and operational retention tools. This is an existing product to harden incrementally, not a blank application to replace.

It is not ready to be represented as a complete paid global marketplace. The shipped payment adapter moves no money; service orders cannot complete the supported payment/delivery path; payout onboarding and execution are absent. More urgently, legacy database policies and RPC overloads undermine newer authorization controls. Several earlier documents describe these areas as fixed, but the actual SQL still contains bypasses. Passing local checks does not establish database or payment correctness.

The recommended sequence is authorization and migration verification → order/licensing/payment integrity → reliable service fulfillment and email → trustworthy dashboards and discovery → scale, mobile/accessibility, and growth. JAM Match remains protected and unchanged.

## 1. Scope, method, and confidence

The review covered the tracked application, SQL, tests, scripts, configuration, deployment assets, and existing documentation: 326 tracked files at the start; 34 `page.tsx` routes; 24 `route.ts` API files with 29 explicit HTTP handlers; 73 component files; 50 library files; seven collaboration Server Actions; one base schema and 27 migrations declaring 36 public tables and five storage buckets. Binary assets were inventoried; this was not a rights or content review of audio, images, or fonts.

Implementation was traced across UI consumers, data helpers, route handlers, RPC definitions, policies, triggers, and migration replacements. Existing audit prose was treated as historical context, not proof. The installed Next.js guides for server/client components, route handlers, and Proxy were consulted, together with the security-best-practices skill's Next.js/React/frontend guidance.

Evidence references use repository-relative `file:line` locations at the revision above. A source finding means the implementation contains the described condition; it is not a claim that an exploit was executed in production. Direct table attacks additionally require the relevant deployed grants and exposed schema. Explicit RPC grants are identified separately. Applied migrations, deployed grants, Auth settings, storage state, and production environment were not accessible as verified evidence.

### Constraints observed

- Only the three requested documentation files were added. Application code, configuration, dependencies, SQL, and existing documents were not changed.
- No migration, schema application, retention execution, storage pruning, live signup, SMTP delivery, payment, or other database operation was executed.
- No environment variable values, credentials, session tokens, or database connection strings are reproduced here. Environment review recorded names and usage only.
- JAM Match logic, routes, APIs, and database structures were not modified. Its existing tests and one additional in-memory fixture check were executed without adding or editing tests.
- No production browser, authenticated end-to-end, real-device, penetration, load, or live Supabase validation was performed. Missing behavior is based on inspected source and repository-wide searches, not assumptions about external systems.

### Verification performed

| Check | Result | What it establishes |
| --- | --- | --- |
| TypeScript `tsc --noEmit --incremental false` | Passed | Static compatibility with installed dependencies; no repository build-info write |
| ESLint `eslint . --no-cache` | Passed | Current configured rules; no automatic fixes |
| Existing test compilation | Passed | Compiled into an isolated temporary directory |
| Existing unit/source checks | 58 passed | Pure logic and source assertions, including two JAM Match cases |
| Email MIME tests | 6 passed | TR/EN rendering, inline logo and MIME composition via stream transport; no email sent |
| JAM Match open-ended budget fixture | Reproduced a mismatch | A `min: 200` budget without a maximum returned a fixture priced below that minimum; see Q-09 |
| Isolated production build | Blocked before application compilation | Installed SWC native module rejected by macOS code-signing/Team-ID restrictions; no WASM fallback installed |
| Lockfile vs installed direct dependency comparison | Drift found | Tests used installed versions, not an `npm ci` reconstruction of the lock |
| Registry vulnerability scan / clean dependency install | Not run | No claim of a current clean CVE report or reproducible release build |
| Source preservation | Checked using initial tracked-file SHA-256 snapshot | Original tracked-file contents unchanged at audit completion |

Node was not on the shell's normal PATH. Checks used the existing bundled Node 24.22.1 executable. The build used a temporary copy of tracked files, excluded environment files, and supplied no Supabase credentials. The build failure is an environment limitation, not evidence of an application compilation defect. Existing smoke scripts were inspected but not run because some authenticate, seed data, or otherwise mutate connected systems.

## 2. Architecture and routing

### Actual topology

```text
Browser
  ├─ Next.js App Router pages + React client components
  │    ├─ direct Supabase Auth / PostgREST / Storage / Realtime
  │    ├─ bearer-authenticated /api/account, /api/reports, /api/admin
  │    └─ cookie-authenticated collaboration Server Actions / sandbox checkout
  └─ one persistent HTML audio player; separate collaboration WaveSurfer players

Next.js server
  ├─ Proxy: refresh cookies, deployment-host gate, account/beta redirects
  ├─ server components: collaboration and admin access checks
  ├─ API handlers: admin, waitlist, reports, health, FX, sandbox/webhook
  └─ privileged server client: settlement, email status, account conversion

Supabase
  ├─ Postgres tables + RLS + SECURITY DEFINER RPCs + triggers
  ├─ Auth identities and browser/server sessions
  ├─ public previews/profile images + private deliveries/collaboration files
  └─ Realtime for conversations, messages, comments, notifications

Operations
  ├─ Vercel configuration
  ├─ Docker/Compose configuration
  └─ manual SQL/retention/storage/smoke scripts and Windows/IIS runbook
```

This is a modular monolith using Supabase as a directly exposed backend, not a separate REST service covering every domain. The `/api` inventory therefore does not describe the full attack surface: browser table writes, executable RPCs, storage policies, and Server Actions are equally important.

`src/lib/supabase-data.ts` combines profile recovery, catalogue reads, dashboards, orders, checkout, downloads, caching, and domain mapping. `src/lib/database.types.ts` supplies manually maintained types. `src/lib/server/` holds privileged workflows, but not every module has a compile-time `server-only` boundary. The helper named `createServiceClient` in `src/lib/server/rate-limit.ts:116` actually uses the anonymous key; the distinct `supabase-service.ts` client uses server privilege. Naming should make the distinction clear.

Most marketplace/account/dashboard pages fetch in client effects. Collaboration uses cookie-authenticated server data and Server Actions. This mixed model can work, but needs consistent identity, error, validation, and authorization contracts. The root layout reads request headers to select host-specific chrome (`src/app/layout.tsx:54`), so recommendations that assume this layout remains entirely static are outdated.

### Page route inventory

| Area | Routes | Notes |
| --- | --- | --- |
| Public catalogue | `/`, `/discover`, `/marketplace`, `/beats`, `/services` | Shared marketplace component; `/discover` and `/marketplace` duplicate the same discovery surface |
| Storefronts | `/listing/[id]`, `/creators/[handle]` | Client data hydration; bundled demo records can precede live records |
| Matching | `/jam-match` | Existing deterministic client matcher; frozen scope |
| Authentication | `/auth/sign-in`, `/auth/sign-up`, `/auth/forgot-password`, `/auth/reset-password` | Actual Supabase flows; production-host signup is directed to preregistration |
| Early access | `/early-access`, `/early-access/verify`, `/verify` | Acquisition and verification entry points; `/verify` is an alias surface |
| Account | `/account/profile`, `/account/settings` | Profile/preferences/readiness; no complete account lifecycle/deletion workflow found |
| Dashboards | `/dashboard`, `/dashboard/buyer`, `/dashboard/creator`, `/dashboard/creator/listings/[id]` | Both commercial capabilities available to a single account |
| Publishing/commerce | `/upload`, `/checkout/[id]`, `/orders/[id]` | Real upload/request/license scaffolding; payment limitations below |
| Messaging | `/messages` | Conversations and live text chat |
| Collaboration | `/collab`, `/collab/new`, `/collab/[projectId]` | Server-guarded projects and version workspace |
| Administration | `/admin`, `/admin/reports`, `/admin/badges`, `/admin/audit`, `/admin/waitlist`, `/admin/retention` | Layout guard plus endpoint checks; database bypasses remain |

Loading/error/not-found boundaries exist, including collaboration-specific states. No dedicated reviews, support-ticket, dispute, payout-onboarding, privacy, or terms page was found. `robots.ts`, `sitemap.ts`, root metadata, manifest, and icons exist; the sitemap covers a small static public set, not live catalogue/profile URLs. Listing/profile-specific server metadata and server 404 semantics need improvement.

### Design system and frontend quality

The repository has canonical CSS tokens (`src/app/globals.css:69`), Tailwind mappings, and Button/Field/Surface/Modal/Toast primitives. Newer admin and early-access screens use them more consistently than older marketplace/profile forms. Many components still duplicate controls and hardcode colors, spacing, and typography. Consolidate gradually while retaining JAMLY's dark music-focused identity and working interaction patterns.

TR/EN dictionaries and USD/TRY display preferences are implemented. Collaboration and notification screens retain Turkish-only text, and some player accessibility labels remain Turkish. Global providers, mutable browser caches, repeated auth/profile reads, and a large shared data helper create coupling. Keep interaction providers small, and split domain data functions behind stable interfaces rather than rewriting the application.

## 3. Backend and API inventory

Admin helpers validate bearer tokens with `auth.getUser`, then check membership/capabilities (`src/lib/server/admin.ts:17`, `:55`). Endpoint validation is handwritten and uneven. Most authenticated responses disable storage caching. These are useful protections, but cannot compensate for weaker direct database policies/RPCs.

| Endpoint | Methods | Boundary and behavior |
| --- | --- | --- |
| `/api/account/status` | GET | Verified bearer; own account, beta, retention, admin truth |
| `/api/health` | GET | Public; anonymous database probe and build metadata; always HTTP 200 |
| `/api/exchange-rate` | GET | Public; uncached external HTML scrape, timeout and fixed fallback |
| `/api/reports` | POST | Verified bearer; report validation; IP/account rate limits |
| `/api/waitlist` | GET, POST | Public aggregate/submission; rate limits and validation; RPC and email attempt |
| `/api/waitlist/verify` | POST | Public; limited token verification via hash RPC |
| `/api/payments/webhook` | POST | HMAC verification; service-role event processing; no sandbox-enable gate |
| `/api/payments/sandbox/complete` | POST | Sandbox feature gate; cookie identity, buyer ownership, UUID/test-card checks |
| `/api/admin/overview` | GET | Admin membership; overview RPC |
| `/api/admin/users` | GET | Admin membership; sanitized filters; maximum 80 rows |
| `/api/admin/listings` | GET | Admin membership; sanitized filters; maximum 100 rows |
| `/api/admin/orders` | GET | Admin membership; maximum 100 rows; text search applied after cap |
| `/api/admin/config/skills` | GET | Admin membership; read-only skill list |
| `/api/admin/users/[id]/status` | PATCH | Admin membership; UUID/status; legacy two-argument status RPC |
| `/api/admin/users/[id]/admin-role` | PATCH | `admin.manage`; UUID/role/reason; omitted role/activity defaults deserve tightening |
| `/api/admin/users/[id]/beta-access` | PATCH | `admin.manage`; UUID/boolean/reason |
| `/api/admin/users/[id]/retention-plan` | PATCH | `admin.manage`; UUID/plan/reason |
| `/api/admin/reports` | GET, PATCH | `report.resolve`; pagination/filtering; resolution RPC |
| `/api/admin/badges` | GET, POST | `badge.manage`; grant/revoke; separate audit-call errors are not enforced |
| `/api/admin/audit` | GET | `audit.view`; filtered pages of 50 |
| `/api/admin/waitlist` | GET | `waitlist.manage`; pages of 50 and multiple count queries |
| `/api/admin/waitlist/[id]/status` | PATCH | `waitlist.manage`; state transition, invitation creation/email |
| `/api/admin/waitlist/[id]/convert` | POST | `admin.manage`; service-role existing-user lookup, beta grant and conversion steps |
| `/api/admin/retention` | GET, POST | `admin.manage`; preview/read and explicitly confirmed execution |

All seven exported actions in `src/app/collab/actions.ts` acquire a verified cookie user: create project, send invitation, respond to invitation, update share, add version, add comment, and change project status. Membership authorization also depends on RLS/triggers. Some update actions return success without checking affected rows (`:94`, `:112`, `:188`); unauthorized or stale no-op updates may appear successful. No per-action abuse limits were found.

The declared rate-limit rules for admin mutations, support creation, and exchange rates are not called (`src/lib/server/rate-limit.ts:23`). Most ordinary writes go directly to Supabase and bypass HTTP limits. The first forwarded IP is trusted, and missing headers produce a fresh identity per request (`:46`); edge/header trust must be verified on each hosting platform. The sandbox cookie endpoint lacks an explicit application Origin/token check; assess its same-site deployment and cookie settings before live money support. Bearer-only admin/report routes do not share that cookie-CSRF precondition.

## 4. Supabase schema, authentication, storage, and RLS

### Schema inventory

| Domain | Declared public tables |
| --- | --- |
| Accounts/access | `profiles`, `profile_follows`, `admin_accounts`, `profile_beta_access`, `profile_retention_settings` |
| Marketplace/orders | `listings`, `order_requests`, `revenue_splits` |
| Messaging | `conversations`, `messages`, `message_attachments` |
| Collaboration | `collab_projects`, `collab_participants`, `collab_versions`, `collab_comments`, `notifications` |
| Operations | `reports`, `support_tickets`, `platform_skills`, `platform_settings`, `admin_audit_log`, `retention_policy_runs`, `rate_limit_counters` |
| Early access | `waitlist_entries`, `waitlist_referrals`, `waitlist_events`, `launch_invites`, `reserved_usernames` |
| Badges | `badge_definitions`, `badge_awards` |
| Finance/email | `payments`, `payment_webhook_events`, `ledger_entries`, `payout_accounts`, `payouts`, `email_outbox` |

RLS is enabled on the declared tables. Effective authorization nevertheless includes every surviving permissive policy, executable function, trigger, column privilege, and view. A safer new policy or projection does not remove an older broad policy or restrict the base table.

### Authentication/access behavior

Actual email/password signup, sign-in, sign-out, password recovery, session refresh, server cookie adapters, and profile initialization exist. Recovery accepts code and hash-token callbacks. Browser session migration and account hooks add complexity. OAuth, MFA, and account deletion flows were not found. External email confirmation, redirect allowlists, SMTP, session expiry, leaked-password controls, and production Auth settings were not verified.

The Proxy refreshes sessions and checks active/beta eligibility on recognized deployment hosts (`src/lib/supabase-middleware.ts:58`, `:142`). Unrecognized hosts return through the gate (`:72`). These host redirects are product-entry controls, not sufficient database authorization: ordinary listing/message/order/storage policies generally do not check suspension or beta state. A retained valid JWT can call Supabase directly.

Profile handle policy, founder headline protection, readiness checks, follow/unfollow, badges, and persistent beta/retention grants exist. Handle timestamp updates are not fully protected, and waitlist-reserved handles are not enforced by profile creation/update. Admin membership is checked server-side but legacy database paths defeat capability separation.

### Storage inventory and contract mismatches

| Bucket | Visibility | SQL-defined control after hardening | Gaps |
| --- | --- | --- | --- |
| `listing-covers` | Public | Owner/prefix writes; image MIME allowlist; 12 MiB | Form cap is 8 MiB; no content inspection pipeline |
| `profile-media` | Public | Owner/prefix writes; image MIME allowlist; 12 MiB | Arbitrary external profile URL entry conflicts with configured image origins |
| `audio-previews` | Public | Owner/prefix writes; restricted audio MIME; 25 MiB | Form advertises 50 MiB and M4A; database rejects those larger/unsupported uploads |
| `license-deliverables` | Private | Creator path; owner or paid noncancelled buyer; tier inheritance; 500 MiB | Current listing/folder entitlement, not exact purchased object snapshot; generic octet-stream ZIP accepted by form but omitted by bucket allowlist |
| `collab-files` | Private | Accepted project membership; uploader/project-owner delete | UI cap 50 MiB only; no repository-defined bucket MIME/size cap |

Evidence: `supabase/schema.sql:853`, `:1310`; `supabase/migrations/20260813_security_hardening.sql:525`, `:562`, `:594`; `src/components/upload-listing-form.tsx:88`; `src/components/FileUploader.tsx:9`.

Public previews are accessible audio objects, not DRM-protected or automatically watermarked previews. Private files use expiring signed URLs and policy checks. No transcoding, waveform-peak generation job, file signature inspection, malware scanning, resumable upload, per-user quota, or processing-status pipeline was found. Public bucket downloads bypass storage read policies by design; private originals should remain private. See [Supabase bucket access behavior](https://supabase.com/docs/guides/storage/buckets/fundamentals).

### Migration and type integrity

- `schema.sql` is a partial baseline; finance, waitlist, badges, beta, and retention require later migrations. `supabase/LIVE_SETUP.md:51` and `:83` omit all August 28 migrations; other runbooks contain newer instructions. There is no single verified release order.
- Filename sorting is unsafe: collaboration revenue references workspace tables before the workspace migration sorts; payments needs the hardening payment enum; retention self-read needs the later-sorting table creation. Do not propose blindly replaying the directory.
- Hardening revokes authenticated execution of `is_admin(uuid)` while surviving policies invoke it (`20260813_security_hardening.sql:631`). `20260828_restore_is_admin_policy_execute.sql:1` repairs that failure, while restoring an enumeration surface. A fresh deployment following the older runbook can therefore fail authorization.
- Hardening's claims of idempotence exceed its implementation: some storage policies are recreated without prior drops (`:571`, `:585`). It also contains historical payment backfill, so reruns require explicit review.
- The manual migration runner has a transaction wrapper but no applied-version/checksum ledger (`scripts/apply-supabase-migration.mjs:29`). Several SQL files also contain their own transaction commands; wrapper and script transaction ownership should be standardized.
- No committed Supabase CLI config, schema-diff gate, complete reproducible migration harness, or executable database role-isolation suite was found.
- `database.types.ts` declares empty relationship arrays and `Views: Record<string, never>` (`:821`), retains the older status RPC, and omits a newer retention argument (`:965`). It is not proof of live schema parity.
- Two differently named order-delivery triggers survive while invoking the replaced split function. Review duplicate execution and financial trigger ownership before adding more triggers.

## 5. Feature implementation assessment

### Marketplace, profiles, and dashboards

Catalogue/listing/profile reads are real Supabase queries, with demo fixtures also shipped in the client. Listing creation uploads preview, cover, and three license packages before inserting a listing. Text/pricing/visibility edits exist. Uploads and insert are not atomic; failures can leave orphaned objects. Existing listing media/package replacement is not a complete workflow.

Live mappers fill moods/use cases with empty arrays, analytics with zeros, and rating/completion/response fields with placeholders (`src/lib/supabase-data.ts:580`, `:601`, `:620`). Mood/use-case filters therefore reject live listings; verified filtering consults demo creators (`src/components/marketplace-browser.tsx:20`, `:69`). The maximum-price filter cannot exceed 500, excluding higher-value work (`:55`, `:98`, `:379`). Reviews and a persisted analytics event pipeline were not found.

Buyer dashboards load actual user orders; creator dashboards load actual listings/orders. Spending/revenue/activity metrics conflate requests, cancelled/unpaid orders, and completed revenue. Shortlists and saved searches use localStorage, not account-backed synchronization. The brief builder generates local text but does not persist or send it. The role-only dashboard cache can show the prior account's data during same-browser account switching (SEC-08).

Creator profiles include editable identity/bio/media/social links and badges/following. Own-profile UI detection accepts equal display names, not only identity (`src/components/creator-profile-view.tsx:40`). Demo handle collisions can shadow a live storefront (`src/app/creators/[handle]/page.tsx:34`). These are UI/data-quality defects, not proof that one user can edit another profile.

### Audio playback and upload

`AudioPlayerProvider` owns one HTML audio element across navigation, with play/pause, seek, duration, volume, errors, and persistent desktop/mobile controls (`src/components/audio-player-provider.tsx:47`). Listing cards and preview components share it. Embedded catalogue waveforms are seeded decorative bars (`embedded-audio-waveform.tsx:122`), and the preview waveform is CSS; neither represents decoded signal amplitude.

Collaboration uses dynamically imported WaveSurfer, real waveform decoding, timestamp comments, Realtime inserts, and private signed files (`src/components/WaveformPlayer.tsx:47`). It has its own playback state, separate from the global player, so simultaneous playback is possible. ZIP versions are uploadable but are not playable audio; format-aware rendering is needed. No queue/next-track, playlists, media-session controls, playback persistence across reload, or streaming/transcoding service was found. Do not equate these previews with a Spotify-scale discovery engine.

Marketplace uploads validate extension/MIME/size and revoke local object URLs. Collaboration validates extension/size and removes an uploaded object if version creation returns failure. Profile image uploads rely on the input's `accept` hint without programmatic extension/MIME/size checks (`creator-profile-editor.tsx:276`, `:713`). These browser checks do not replace bucket or trusted content validation. Marketplace uploads have no complete rollback across parallel assets and database insert. Limits disagree with buckets, as above. Large decoded collaboration audio can increase client memory; no measured memory profile or load result is claimed.

### Messaging and notifications

Real conversation creation, participant-scoped reads, text inserts, unread flags, last-message synchronization, and Realtime subscriptions exist (`src/lib/messaging-data.ts:22`, `:63`, `:77`, `:116`). A database trigger limits message updates to `is_read` (`supabase/schema.sql:761`). Demo chat is explicitly in-memory and visibly labeled; recoverable failures can also fall back to it (`src/lib/use-conversations.ts:69`).

Conversation lists and message histories fetch all rows with no pagination. Each Realtime message change can cause complete conversation/profile/listing/unread reloads (`use-conversations.ts:106`). The message hook listens for inserts but not remote read-status updates (`use-messages.ts:75`), so read receipts are not a complete user-visible feature. No attachment upload UI, typing/presence, block/mute, DB-enforced abuse quotas, or offline send queue was found; `message_attachments` is schema foundation only.

Notification storage is recipient-scoped and immutable except allowed read state. The bell loads only the latest 20, subscribes to updates, and optimistically marks reads without handling failures (`notification-bell.tsx:23`, `:85`). Its titles/links cover collaboration invites/versions/comments; every link resolves to collaboration. General order/payment/message notifications, preferences, push delivery, and a complete inbox were not found. Realtime publication/deployment delivery remains unverified.

### JAM Match — read-only, protected scope

`/jam-match` renders a five-step bilingual questionnaire for need, genre, budget, deadline, and ready/custom work. It loads live listings/creators or demo fixtures, runs deterministic weighted ranking, filters unsuitable results, and shows ranked creator/listing cards with reasons (`jam-match-entry.tsx:49`, `:109`; `jam-match.ts:109`, `:387`). It is implemented matching logic, not a hosted AI inference service. No dedicated JAM Match API handler, vector index, persisted answer history, or dedicated matching table was found.

Existing tests cover guitar-custom and trap-ready scenarios and pass. A read-only fixture reproduced an open-ended budget mismatch: `isWithinBudget` returns true whenever maximum is absent (`jam-match.ts:395`), so the 200-plus option can return a lower-priced result. Live mapper placeholders also deprive the existing ranker of mood/reputation/conversion inputs. This audit documents those facts only. No ranking, interface, route, API, shared input contract, or database change for JAM Match is approved or scheduled for implementation by this audit.

### Orders, licensing, payments, and collaboration economics

Beat checkout offers three prices/terms, creates an unpaid order using the newer RPC, then offers explicitly gated sandbox completion. Purchase stores title/terms/file snapshots, but order mapping and download UI use mutable listing paths/current terms instead (`src/lib/supabase-data.ts:413`, `:426`; `license-delivery-panel.tsx:30`). Private storage gates paid noncancelled orders and tier inheritance; exclusivity and legacy purchase paths remain unsafe.

Service requests insert a brief/budget, create order context, and support participant messages. They do not have a supported payable amount/checkout UI: the sandbox amount reads `license_price`, while the service request writes `budget`. The state machine requires payment before delivery. This is a broken completion path, not a finished service marketplace.

The provider factory always returns sandbox (`provider.ts:119`); `PAYMENT_PROVIDER` does not select an implemented live adapter. Payment records, webhook-event deduplication, ledger entries, commission, refund SQL, payout tables, and balance queries exist. There is no live charge/refund integration, creator KYC/onboarding, payout executor, dispute workflow, tax/invoice flow, or reconciliation worker. Accepted refund/payout events are currently dropped as processed. Cancellation does not initiate a refund.

Collaboration has owner-created projects, invited/accepted participants, percentages, versions, comments, and status changes. Share aggregation does not lock the parent project, allowing concurrent updates to defeat total-share assumptions (`supabase/schema.sql:1417`). Accepted shares can still change; there is no durable accepted split agreement/version. Delivered/paid orders can generate decimal `revenue_splits`, while the payment ledger credits the seller rather than allocating participant balances. The tested percentage-allocation helper is not proof that actual payout allocation is connected.

### Administration, early access, email, and retention

Admin pages expose overview, users, listings, orders, waitlist, reports, badges, audit, and retention. Capability checks and append-protected audit records exist. Legacy policies/RPCs undermine role separation; some mutation/audit steps are separate and audit errors ignored. User/listing/order caps hide larger inventories, while waitlist summaries issue multiple exact counts.

Early access includes validation, consent, referral codes/credit, launch signals, verification hashes, invites, beta conversion, reserved usernames, and administrator workflows. Public executable RPCs defeat inbox verification and HTTP abuse controls. Conversion finds an existing auth user and makes multiple independent writes; it is neither account creation nor an atomic conversion. Its lookup stops after 2,000 users (`admin/waitlist/[id]/convert/route.ts:108`).

SMTP email composition is well tested locally: localized escaped HTML/plain text, CID logo, SMTP options, outbox rows and status updates. Sending is attempted inline. No retry/claim worker or verification resend route exists; duplicate registration skips email creation, so an initial failure has no supported recovery. The welcome helper is unused; badge-earned sending is not connected. Public queue insertion must be closed before introducing a worker.

Retention has admin preview/confirmation, plan multipliers, run reports, SQL cleanup and storage/artifact tooling. Source preserves identity and financial records and excludes order-linked message cleanup. Storage reference collection includes purchased delivery snapshots (`scripts/audit-storage-retention.mjs:184`), which is a useful safeguard. Schedules in runbooks are instructions, not proof of an installed scheduler. Failure logs inserted before reraising are normally rolled back (`20260828_retention_run_log_controls.sql:249`). Storage reference collection and later deletion are not one atomic operation; execution needs revalidation and backup/restore evidence. None was executed here.

## 6. Security findings

Severity reflects plausible impact and stated prerequisites. No live exploit was attempted. Fix recommendations describe future scoped work; this audit implements none. For database functions, explicit execution privileges must be reviewed for every signature; see [Supabase function security guidance](https://supabase.com/docs/guides/database/functions) and [Data API security](https://supabase.com/docs/guides/api/securing-your-api).

### SEC-01 — Critical: legacy admin policies bypass capabilities

- **Rule:** NEXT-AUTH-001; least-privilege database authorization.
- **Evidence:** `supabase/schema.sql:282` grants all admin-account operations to `is_admin(auth.uid())`; `20260813_admin_rbac_audit.sql:119` accepts every active admin role. The old policy is not removed. Broad legacy policies also survive on other admin-managed tables.
- **Impact:** A low-privilege admin could promote their account to super-admin and control the platform, bypassing role-change auditing and safeguards.
- **Prerequisite/uncertainty:** Deployed authenticated table UPDATE grants and schema exposure; not explicitly established or revoked by repository SQL, and not verified live.
- **Recommendation:** Inventory effective policies/grants, remove broad legacy paths in a reviewed migration, enforce role/field-specific operations, and test analyst/support/finance/admin negative cases directly against PostgREST. Restrict low-privilege administrative access until verified.

### SEC-02 — High: authenticated legacy purchase overload disables exclusives for free

- **Rule:** NEXT-AUTH-001; authoritative commerce state.
- **Evidence:** `schema.sql:439` defines the `(uuid, license_tier, text)` purchase function; `:530` marks exclusive sold/inactive before payment; `:541` explicitly grants authenticated execution. Hardening creates a separate JSONB overload (`20260813_security_hardening.sql:336`) without retiring the text signature.
- **Impact:** A signed-in nonowner can remove an active beat from sale without paying, when this defined RPC is deployed.
- **Recommendation:** Retire/restrict the obsolete signature only after enumerating callers; enforce all exclusivity at settlement; add direct legacy-RPC denial tests. UI use of the new signature is insufficient mitigation.

### SEC-03 — High: public webhook falls back to a known signing secret

- **Rule:** NEXT-SECRETS-001; fail-closed privileged configuration.
- **Evidence:** `src/lib/server/payments/provider.ts:63` has a built-in fallback; factory always selects sandbox (`:119`). `src/app/api/payments/webhook/route.ts:23` does not enforce the sandbox-enable gate used by the completion endpoint.
- **Impact:** With the service-role client and payment migrations present, a caller knowing an order ID/amount/currency can forge a paid settlement and file entitlement if the signing variable is omitted. This is entitlement fraud; sandbox moves no real money.
- **Recommendation:** Fail closed on missing secrets, distinguish production/test endpoints and data, validate provider selection and event freshness, and verify settlement never trusts a public default. The fallback value is intentionally not reproduced.

### SEC-04 — High: service INSERT permits forged paid/delivered state

- **Rule:** NEXT-INPUT-001 and NEXT-AUTH-001.
- **Evidence:** `schema.sql:414` checks the buyer/service/listing relationship, not server-owned payment/status/value fields. Sensitive-field protection is UPDATE-only (`:557`; hardening `:305`).
- **Impact:** A buyer with direct INSERT grants can create false paid/delivered service history and associated split records. This does not itself create real payment ledger credit or prove payout theft.
- **Recommendation:** Route creation through an authoritative command or enforce INSERT defaults/allowed columns in the database; reject caller-owned payment/fulfillment snapshots and amounts; test direct malicious inserts.

### SEC-05 — High: anonymous waitlist verification does not prove inbox ownership

- **Rule:** NEXT-AUTH-001; verification-token trust boundary.
- **Evidence:** `20260813_waitlist.sql:275`, `:413`, `:424`, `:487` expose join with caller-chosen token hash and verify using that hash. The newer join overload remains public (`20260828_waitlist_launch_signal.sql:13`, `:168`).
- **Impact:** Anyone can choose a hash, register an arbitrary email, and immediately verify it; referral credit, status and known-email metadata can be abused. Direct RPC calls bypass HTTP rate limits and server-side validation. No honeypot or CAPTCHA was found in the HTTP submission flow either.
- **Recommendation:** Make token issuance/verification a trusted boundary, retain only intentionally public aggregates, bind proof to a server-generated secret and lifecycle, and test direct RPC denial. Existing token hashing alone does not fix caller-controlled issuance.

### SEC-06 — High: unrestricted anonymous email enqueue

- **Rule:** NEXT-AUTH-001 and NEXT-INPUT-001.
- **Evidence:** `20260813_email_outbox.sql:44` accepts recipient/subject/template/payload in SECURITY DEFINER code; `:89` grants anonymous/authenticated execution.
- **Impact:** Queue pollution, arbitrary payload growth and potential mail abuse. Delivery amplification depends on the drain path; the audit did not send mail or demonstrate arbitrary queued rows being sent.
- **Recommendation:** Restrict producers, derive recipients/templates from authorized domain events, bound payloads, then implement a claimed/idempotent retry worker. Do not attach a worker to the current public enqueue surface.

### SEC-07 — High: suspension/beta restrictions stop at the application host gate

- **Rule:** NEXT-AUTH-001/002.
- **Evidence:** Host/account checks in `supabase-middleware.ts:58`, `:142`; listing/message/order/storage policies mostly check ownership/membership only.
- **Impact:** A valid retained JWT can continue direct Supabase actions allowed by these policies despite application suspension/beta rejection. Unknown-host handling is also permissive.
- **Recommendation:** Define suspension versus beta semantics explicitly and enforce sensitive-action eligibility in the database/API boundary, with deployment host validation and session-revocation procedures. Preserve intentional public reads.

### SEC-08 — High privacy: dashboard cache is keyed by role, not account

- **Rule:** NEXT-AUTH-001; client identity isolation.
- **Evidence:** `src/lib/use-dashboard-data.ts:34`, `:52`, `:110` initialize from role-keyed module memory; no auth-change subscription clears it. Header sign-out does not clear this cache.
- **Impact:** Within the cache lifetime, account B in the same browser application session can briefly see account A's profile/order briefs/prices. This is client-memory disclosure, not database permission escalation.
- **Recommendation:** Key data by authenticated user, clear immediately on identity changes, discard stale requests, and add a same-browser account-switch regression test. This can be fixed independently of JAM Match and schema changes.

### SEC-09 — High commercial integrity: exclusive settlement has no single winner

- **Evidence:** `20260813_security_hardening.sql:477` updates a listing only if unsold but does not reject a losing claim. `20260815_validate_payment_amount.sql:27` locks/orders and validates amount, not a listing-level exclusive invariant.
- **Impact:** Two orders created before the first settlement can both become paid/entitled under distinct payment IDs, even if settled sequentially.
- **Recommendation:** Define atomic listing-level ownership/reservation, a single-winner invariant, and refund/compensation for losing real charges before live payments. Protect seller updates to exclusivity as well.

### SEC-10 — High/medium: legacy status RPC bypasses newer admin workflow

- **Evidence:** Two-argument `admin_set_profile_status` remains executable (`schema.sql:684`, `:710`); RBAC adds a separate three-argument overload (`20260813_admin_rbac_audit.sql:229`). API still passes two arguments (`src/app/api/admin/users/[id]/status/route.ts:31`).
- **Impact:** Legacy callers bypass reasons/audit/self-action/last-admin safeguards. PostgREST ambiguity with defaults may also break the endpoint; actual dispatch was not tested.
- **Recommendation:** Resolve one authoritative signature, preserve legitimate callers through a controlled transition, and test both authorization and audit atomicity.

### SEC-11 — Medium: base-table reads expose internal moderation/profile fields

- **Evidence:** Public profile SELECT remains `USING(true)` (`schema.sql:244`) despite `public_profiles`. Reporter-own report SELECT includes internal notes (`20260813_admin_rbac_audit.sql:405`, `:452`). Requester support SELECT/INSERT similarly expose or permit internal/workflow fields (`:540`, `:545`).
- **Impact:** Internal notes/moderation state can leak or be caller-supplied when relevant table/column grants exist. A safe view does not close the base table.
- **Recommendation:** Restrict base-column privileges and expose explicit projections/commands; test actual direct reads/inserts for anonymous and ordinary users.

### SEC-12 — Medium: seller/profile state fields are not sufficiently protected

- **Evidence:** Listing owner UPDATE covers all fields (`schema.sql:382`), including `exclusive_sold`. Profile owner UPDATE and handle trigger permit timestamp reset before another handle change (`:248`, `:320`).
- **Impact:** Sellers can reset sold state when row access permits; users can bypass handle cooldown. Waitlist-reserved handles are not enforced by profile writes.
- **Recommendation:** Protect state-machine fields/timestamps and reserve identity fields through authoritative commands. Coordinate with listing readability and purchase history, not JAM Match ranking.

### SEC-13 — Medium: upload/abuse limits are incomplete

- **Evidence:** Collaboration bucket lacks SQL MIME/size caps; messages/orders/storage can bypass HTTP rate limits; public FX/health have no limiter (`server/rate-limit.ts:23`; `api/exchange-rate/route.ts:14`).
- **Impact:** Storage/database cost abuse and invalid uploads; raw MIME declarations do not establish file safety.
- **Recommendation:** Align bucket/form contracts, add quotas and trusted-boundary abuse control, validate content where appropriate, and limit expensive public handlers. Verify forwarded-header trust at the edge.

### SEC-14 — Medium: operational database clients disable certificate verification

- **Evidence:** `scripts/apply-supabase-migration.mjs:32`, `scripts/run-retention-cleanup.mjs:27`, `scripts/audit-storage-retention.mjs:41` set `rejectUnauthorized: false`; schema application follows the same pattern.
- **Impact:** These privileged connections do not verify database server identity, increasing interception risk under a hostile network/trust path.
- **Recommendation:** Configure trusted CA/server verification and test it in operations environments before changing deployment behavior. No insecure connection was opened during this audit.

### Defense strengths and residual verification

React text rendering, escaped email templates, social URL scheme validation, search sanitization, parameterized operational SQL, runtime admin UUID checks, HMAC constant-time comparison, payment amount validation, append-protected ledgers/audits, paid-file policies, and global CSP/frame/MIME/referrer/permissions headers are present. No attacker-controlled raw HTML/code-execution sink was confirmed; the raw inline recovery script is application-owned static text. This is not an exhaustive absence guarantee.

Production CSP excludes development eval but retains inline scripts/styles (`next.config.mjs`). The existing rationale cites avoiding dynamic rendering even though root layout already reads headers; reassess nonce/hash feasibility using the installed framework behavior, without weakening CSP or breaking recovery/RSC scripts. Verify deployed cookie flags, redirect/origin rules, edge limits, TLS termination, logs, backups, and credentials independently. Only `.env.example` is tracked; `.env.local` is ignored. Git history was not exhaustively scanned for historical secrets.

## 7. Functional defects, performance, and technical debt

| ID | Priority | Evidence and consequence | Recommended direction |
| --- | --- | --- | --- |
| Q-01 | P0 | Service budget has no payment flow; `order-request-button.tsx:77`, sandbox amount `route.ts:65`, paid-before-delivery SQL | Authoritative service quote/checkout, funded fulfillment and buyer acceptance |
| Q-02 | P0 | Refund/payout events recognized but marked processed without handling; `provider.ts:114`, `process-event.ts:42`, `:60` | Explicit event/state matrix, durable retry and reconciliation; late failures must not revoke paid state |
| Q-03 | P0 | Download/history uses current listing rather than stored snapshot; `supabase-data.ts:426`, `license-delivery-panel.tsx:30` | Immutable order terms/object entitlement end to end |
| Q-04 | P0 | Listing price strings initialized once but saved using current currency/rate; `listing-editor-form.tsx:40`, `:104`, `:223` | Canonical money state or frozen editing currency; no-op/rate-switch tests |
| Q-05 | P1 | Owner SELECT missing for inactive unsold listings; `schema.sql:374`, `supabase-data.ts:159` | Owner-readable management lifecycle; verify unpublish/republish under RLS |
| Q-06 | P1 | Category edit changes category/prices but not license type/packages; `listing-editor-form.tsx:107`, `:161` | Validated Beat/service transition or deliberate restriction until complete |
| Q-07 | P1 | Live mood/use-case arrays empty; verified filter uses demo lookup; `supabase-data.ts:580`, `marketplace-browser.tsx:69` | Truthful supported filters; shared mapper/schema changes require JAM Match contract review |
| Q-08 | P1 | Fixed catalogue price ceiling; `marketplace-browser.tsx:55`, `:98`, `:379` | Unset maximum or data-driven/server query range |
| Q-09 | Deferred/frozen | Open-ended budget ignores minimum; `jam-match.ts:395`; existing fixture reproduced lower-price match | Record only; separate explicit authorization required for any JAM Match change |
| Q-10 | P1 | Metrics count requests/cancellations; `dashboard/buyer/page.tsx:54`, creator `page.tsx:50`; mappers invent zero/response fields | Define paid gross/net/earned/requested/open concepts; unknown is distinct from zero |
| Q-11 | P1 | `Dockerfile:25` runner omits `public`; Compose passes only public Supabase pair | Package static/email assets and complete build/runtime variable contracts |
| Q-12 | P1 | Email send inline, no resend/retry; `mailer.ts:60`, waitlist `route.ts:159`; conversion writes nonatomically | Authorized transactional outbox and recoverable onboarding |
| Q-13 | P1/P2 | Catalogue/profiles/orders/messages downloaded without pagination; `supabase-data.ts:124`, `:230`, `:245`; `messaging-data.ts:22`, `:63` | Bounded projections/cursor pagination, indexed server filters and query-plan evidence |
| Q-14 | P2 | Message changes reload complete conversation hydration; `use-conversations.ts:106` | Narrow subscriptions, incremental updates, reconnect/backfill, request deduplication |
| Q-15 | P2 | Eager prefetch of many routes irrespective of connection/auth; `navigation-performance.tsx:6`, `:41` | Intent/connection-aware prefetch after measuring actual traces |
| Q-16 | P2 | FX HTML scrape per request and static fallback; `api/exchange-rate/route.ts:14`, `:42` | Cached quote source, freshness/error contract; pricing must not silently drift |
| Q-17 | P2 | Health HTTP 200 even dependency failure, unconfigured Supabase considered okay; `api/health/route.ts:22` | Separate liveness/readiness/degraded states; no secret-bearing diagnostics |
| Q-18 | P2 | Manual types, monolithic helpers/components, no committed CI, source-string tests | Domain modules with stable contracts, generated types, executable integration/release gates |
| Q-19 | P2 | Demo handle shadows live and same-name owner UI; creator page `:34`, profile view `:40` | Identity-based ownership; explicit demo boundary preserving demo functionality |
| Q-20 | P2 | Collaboration shares/ledger disconnected and concurrent totals unsafe; `schema.sql:1417`, payment ledger SQL | Locked/versioned accepted agreement and reconciled minor-unit allocations |
| Q-21 | P2 | Retention failure log rolled back; run-controls migration `:249`; scheduler external | Durable failure telemetry and verified dry-run/restore/execution procedure |
| Q-22 | P2 | External profile image URLs accepted but optimizer/CSP restrict origins; profile editor `:321` | Trusted upload/URL validation and consistent image fallbacks |

Performance concerns above are source-derived scaling risks, not measured regressions. No Core Web Vitals, bundle analyzer, SQL EXPLAIN, concurrent-user load, storage egress, or mobile memory measurements were captured. Public image optimization, local fonts, lazy WaveSurfer import, cleanup of subscriptions/object URLs, and the single preview audio element are useful foundations to preserve.

### Mobile and accessibility

Responsive grids, a mobile navigation drawer, focus rings, modal/drawer focus trapping/restoration, reduced-motion styles, player adaptations, and message list/chat switching exist. Responsive source is not proof of usability on a device.

Specific review targets:

- Messages impose `min-h-[600px]` alongside viewport height (`messages-page.tsx:114`); short screens, keyboards, and persistent audio need browser validation.
- The custom select lacks a full listbox keyboard model (`ui-select.tsx:43`, `:107`); the price slider lacks a clear accessible label and quick toggles lack pressed state (`marketplace-browser.tsx:377`, `:445`).
- Some controls are 36–40px despite larger-target design comments. Low-opacity copy requires measured contrast checks.
- Nested main landmarks occur because the root wraps pages in `main` and pages can add their own (`layout.tsx:72`; listing editor page). Notification/player language labels are inconsistent.
- Mobile audio progress is a thin top strip; test actual touch/keyboard access. Independent collaboration/global players need an explicit playback policy.

Future acceptance matrix: 320/375/390/768/1024/1440 widths; landscape; 200% zoom; long TR/EN copy; keyboard-only navigation; screen-reader names/focus; mobile keyboard; sticky header/player/modal stacking; slow/offline states; failed upload; authenticated buyer/creator/admin workflows. No screenshot-based pass is claimed by this audit.

## 8. Dependencies, environment, and deployment

### Direct dependencies

`package.json` targets Node 24.x, npm lockfile v3, Next 16/React 19, TypeScript strict and Tailwind 3. Scripts explicitly select Webpack. Older architecture prose saying Turbopack is stale. Lockfile contains 488 package entries including root; all non-root non-link entries have integrity metadata. Installed packages are partly different, including a newer React minor, so local passes do not validate the exact release dependency graph.

| Package | Locked | Installed during audit |
| --- | --- | --- |
| `@supabase/ssr` | 0.12.4 | 0.12.7 |
| `@supabase/supabase-js` | 2.112.3 | 2.116.0 |
| `clsx` | 2.1.1 | 2.1.1 |
| `lucide-react` | 0.468.0 | 0.468.0 |
| `next` | 16.3.0 | 16.3.4 |
| `nodemailer` | 9.0.6 | 9.1.1 |
| `react`, `react-dom` | 19.2.8 | 19.3.0 |
| `sharp` | 0.35.3 | 0.35.4 |
| `wavesurfer.js` | 7.12.11 | 7.12.12 |
| `@types/node` | 20.19.43 | 20.19.43 |
| `@types/nodemailer` | 8.0.1 | 8.0.1 |
| `@types/react`, `@types/react-dom` | 19.2.18 / 19.2.4 | 19.3.0 / 19.3.0 |
| `autoprefixer` | 10.5.0 | 10.5.6 |
| `eslint` | 9.39.5 | 9.39.5 |
| `eslint-config-next` | 16.3.0 | 16.3.4 |
| `pg` | 8.22.0 | 8.23.0 |
| `playwright` | 1.62.1 | 1.63.0 |
| `postcss` | 8.5.26 | 8.5.28 |
| `tailwindcss` | 3.4.19 | 3.4.19 |
| `typescript` | 5.9.3 | 5.9.3 |

No live payment SDK, queue worker dependency, persisted client query cache, error-monitoring SDK, or migration framework was found. Their absence does not mandate a new library; first define the required boundary. Node typings lag the runtime major and Nodemailer typings lag its runtime major; assess mismatches during a reproducible install. Historical `npm audit` success in release notes is not a current vulnerability assessment. Use a clean isolated `npm ci`, current advisory scan, tests, and production build before selecting upgrades; do not replace dependencies speculatively.

### Environment contract — names only

| Group | Referenced names | Assessment |
| --- | --- | --- |
| Public Supabase | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser/build-visible by design; security depends on grants/RLS, not hiding the public key |
| Privileged Supabase/SQL | `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DATABASE_URL`, `DATABASE_URL` | Server/operations only; distinct from public client; no values shown |
| Payments | `PAYMENT_PROVIDER`, `SANDBOX_PAYMENTS_ENABLED`, `PAYMENT_WEBHOOK_SECRET` | Provider selector documented but unused by factory; secret must fail closed |
| Hosts/URLs | `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_PRE_REGISTER_SITE_URL`, `PRE_REGISTER_SITE_URL`, `JAMLY_MAIN_HOSTS`, `JAMLY_PRE_REGISTER_HOSTS`, `JAMLY_BETA_ALLOWED_HANDLES` | Multiple host/default sources; sample does not enumerate all referenced keys |
| Email | `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS`, `EMAIL_REPLY_TO_ADDRESS`, `EMAIL_SMTP_HOST`, `EMAIL_SMTP_PORT`, `EMAIL_SMTP_SECURE`, `EMAIL_SMTP_USER`, `EMAIL_SMTP_PASSWORD`, `EMAIL_SUPPRESSED_RECIPIENT_DOMAINS` | Transport/suppression configured server-side; production delivery not checked |
| Rate/operations | `RATE_LIMIT_SALT`, `RETENTION_ADMIN_PROFILE_ID`, `STORAGE_ORPHAN_GRACE_DAYS`, `SMOKE_ARTIFACT_KEEP_DAYS`, `SMOKE_ARTIFACT_MAX_MB`, `SMOKE_BASE_URL`, `SMOKE_PRE_REGISTER_URL`, `SMOKE_LOCAL_WAITLIST_URL` | Default salt and header trust need production configuration; operational scripts can mutate state |
| Build/platform | `JAMLY_DEPLOYMENT`, `JAMLY_BUILD_ID`, `JAMLY_SOURCE_REVISION`, `GOOGLE_SITE_VERIFICATION`, `APP_PORT`, `NODE_ENV`, `VERCEL`, `VERCEL_GIT_COMMIT_SHA`, `VERCEL_PROJECT_PRODUCTION_URL`, `NEXT_TELEMETRY_DISABLED`, `HOSTNAME`, `PORT` | Build/runtime/host responsibilities are split across files; needs one validated manifest |

`.env.example` and `.env.local` exist. Only the example is tracked. The local file's key names were inspected without displaying values; it is not evidence of production settings. Build-time public variables are inlined and must be set before building. No credential rotation or environment mutation was performed.

### Deployment and operations

Vercel declares npm install/build/dev commands. Docker is multi-stage, production-mode, and uses a nonroot runtime user, but omits `public` from its final image. This breaks static font/logo/favicon assets and the email CID attachment read (`mailer.ts:198`). Compose declares only the public Supabase pair; it does not wire the service-role, SMTP, host/beta, or payment configuration needed by the full application. Public build URL variables also need a complete build-time contract.

Docker healthchecks probe `/` and treat redirects/other responses below 500 as healthy, while `/api/health` itself returns 200 for degraded state and accepts unconfigured Supabase. These are liveness-like checks, not marketplace readiness. Windows/IIS setup and scheduled-task instructions are detailed, but actual deployed service, proxy, scheduler, TLS, restore drills, and log retention were not inspected. No tracked CI workflow was found. Deployment correctness should be established in an isolated release environment before promotion.

## 9. Architectural recommendations and independence boundaries

1. **Retain the existing stack and functionality.** Build stable domain modules for identity/access, catalogue, order commands, entitlement, financial accounting, messaging, collaboration, and operations. Keep UI controls and read projections separate from privileged transitions.
2. **Make database authorization authoritative.** Explicitly enumerate function signatures and table/column grants, remove obsolete permissive paths deliberately, and prove negative cases with multiple roles. Use the Proxy for entry UX/session refresh, with authorization at the actual data/action boundary.
3. **Make commerce server-owned and transactional.** Price/currency/terms snapshots, payment transitions, exclusivity, cancellations/refunds, and entitlement must form a coherent state machine. Treat order gross, creator net, platform commission and collaborator allocations as distinct reconciled quantities.
4. **Implement asynchronous work only behind trusted producers.** Secure the outbox first; then add idempotent claims, retries, dead letters, and operational visibility. Use similarly explicit upload-processing and financial reconciliation jobs when required.
5. **Introduce bounded query contracts.** Project only needed public/private fields; paginate before transmitting; index actual filters; use account-keyed caching and targeted Realtime invalidation. Preserve existing demo behavior while making deployment mode explicit.
6. **Make product signals truthful.** Display unknown/unavailable separately from zero. Connect paid order/review/analytics evidence before claiming verified popularity, earnings, response speed, or recommendation quality.
7. **Add reproducible release evidence.** Clean locked install, executable migration/authorization/payment tests in a disposable database, production build, mobile/accessibility tests, and packaged-asset/readiness checks.

Safe independent candidates are documentation/runbook reconciliation, disposable test harness/CI, account-cache isolation, currency editor integrity, Docker asset packaging, health semantics, selected accessibility/localization changes, and bounded admin queries. Each needs focused regression checks but no JAM Match change.

Authorization cleanup, payment settlement/exclusivity, immutable delivery, waitlist proof/outbox security, category/licensing transitions, and collaboration accounting are coupled workstreams. Shared catalogue/profile schemas, mappers, or signal dictionaries also feed JAM Match: changing them is not an independent matching-neutral task. The roadmap names these dependencies and keeps protected matching changes deferred.
