# JAMLY feature status

Audit date: 2026-12-10

Revision: `c6df707d62d75e30acc491f51ae37ed5f6c7ac30`

Evidence and finding details: [Codebase audit](CODEBASE_AUDIT.md)

Dependencies and sequencing: [Development roadmap](DEVELOPMENT_ROADMAP.md)

## Classification rules

Each feature below has one primary classification. Narrow capabilities are separated from their surrounding unfinished workflow.

| Classification | Meaning in this audit |
| --- | --- |
| Fully implemented | The inspected source contains a complete implementation of the stated narrow capability; this does not certify production configuration or live operation |
| Partially implemented | Meaningful implementation exists, but a necessary part of the stated workflow is absent or disconnected |
| Missing | No executable implementation of the stated capability was found; a table, type, comment, or mock is insufficient |
| Broken | A concrete source defect prevents intended behavior or defeats its security/integrity contract under the stated conditions |
| Requires improvement | The capability exists but needs correctness, security, scalability, usability, or operational strengthening |

Verification limits apply to every row: no live Supabase or authenticated end-to-end operations were executed; deployed migrations/grants/Auth settings/credentials remain unverified. TypeScript, lint, 58 unit/source checks, and six email MIME tests pass against installed packages. The isolated production build was blocked by native SWC code signing. Installed dependencies differ from the lockfile. References below identify source evidence, not a runtime certification.

## Frontend, discovery, and creator identity

| Feature | Classification | Inspected implementation and remaining gap |
| --- | --- | --- |
| App Router shell and route boundaries | Fully implemented | 34 pages, shared host-aware header/footer/providers, loading/error/not-found components; `src/app/layout.tsx`, `src/app/global-error.tsx` |
| Shared design system | Requires improvement | CSS/Tailwind tokens and reusable UI primitives exist; older forms/cards duplicate controls and hardcoded styling; `globals.css:69`, `components/ui/` |
| Marketplace catalogue browsing | Partially implemented | Live active listing/profile hydration plus demo fixtures; unbounded client fetching/filtering, no server pagination; `supabase-data.ts:124`, `marketplace-page-content.tsx` |
| Category, genre, text, delivery filters | Requires improvement | Implemented client predicates; scalability and fixed price-ceiling problems; `marketplace-browser.tsx:69` |
| Open-ended catalogue price discovery | Broken | Default and maximum slider cap exclude listings priced above 500; `marketplace-browser.tsx:55`, `:98`, `:379` |
| Live mood/use-case filters | Broken | Live mapper emits empty arrays; selecting either removes live results; `supabase-data.ts:580`, browser `:92` |
| Live verified-creator filter | Broken | Filter looks up bundled demo creators instead of live profiles; `marketplace-browser.tsx:20`, `:69` |
| Listing detail presentation | Partially implemented | Media, price/license terms and contact/order controls exist; generic/live placeholders, current-record dependencies and client missing-record semantics; `listing-detail-view.tsx` |
| Listing creation | Partially implemented | Real asset uploads and insert, beat prices/packages and validation; no atomic rollback/resumable processing; `upload-listing-form.tsx:224`, `:301` |
| Listing text and price editing | Broken | Current currency/rate can reinterpret initialized price strings, changing value on save; `listing-editor-form.tsx:40`, `:104`, `:223` |
| Beat/service category transitions | Broken | Editor changes category/prices without license-type/package transition; `listing-editor-form.tsx:107`, `:161` |
| Listing visibility / inactive management | Broken | Controls exist, but RLS lacks owner SELECT for unsold inactive listings; unpublish/republish requires DB integration verification; `schema.sql:374`, `supabase-data.ts:159` |
| Existing listing media/package replacement | Missing | Editor preserves existing media; no complete replacement workflow found; `listing-editor-form.tsx` |
| Creator storefront and profile editing | Partially implemented | Real profile/bio/media/social/readiness data; demo collision, same-name ownership UI and placeholder reputation; creator page `:34`, `creator-profile-view.tsx:40` |
| Creator following | Fully implemented | Follow/unfollow/count with authenticated ownership, self-follow rejection and corresponding SQL; `use-creator-follow.ts:55`, `schema.sql:257` |
| Username policy and reservations | Requires improvement | Normalization, uniqueness/cooldown and waitlist reservations exist; timestamp bypass and reservation/profile enforcement gap; `schema.sql:320`, `:799` |
| Founder headline protection | Fully implemented | Application policy and database trigger exist, with existing regression test; `profile-policy.ts`, founder migration |
| Creator readiness indicator | Fully implemented | Computes profile completeness and actual active listing readiness, distinct from reputation; `profile-readiness.ts`, account/profile page |
| Earned/admin badges and showcase | Requires improvement | Definitions, awards, evaluation, visibility and admin UI exist; legacy admin policies weaken intended capability separation; badges migration and `badge-display.tsx` |
| Buyer reviews and reputation calculation | Missing | No review table/submission/aggregation flow found; live ratings/completions are mapper placeholders; `supabase-data.ts:620` |
| Persisted discovery/listing analytics | Missing | No implemented view/play/save/conversion event pipeline found; live analytics are zero-filled; `supabase-data.ts:601` |
| Demo/live isolation | Requires improvement | Demo labels/fallbacks exist, but demo handles can shadow live profiles and recoverable failures may switch data source; creator page `:34`, `use-conversations.ts:69` |
| TR/EN localization | Requires improvement | Dictionaries/providers and translated main flows exist; collaboration/notifications/player labels retain Turkish-only text; `i18n.ts`, `notification-bell.tsx` |
| USD/TRY display and input conversion | Requires improvement | Display conversion exists; uncached FX scraping/fallback and editable-money currency drift remain; language provider and listing editor |
| Public SEO and indexability | Partially implemented | Root metadata, robots and static sitemap exist; no complete inventory sitemap or per-listing/profile server metadata; `src/app/sitemap.ts`, `layout.tsx` |
| Privacy/terms product pages | Missing | No dedicated routes found among the 34 pages; license copy is not a complete site policy flow |

## Buyer and creator dashboards

| Feature | Classification | Inspected implementation and remaining gap |
| --- | --- | --- |
| Unified account dashboard | Requires improvement | One account can use buyer and creator capabilities; cache/metrics issues; `dashboard/page.tsx`, `use-dashboard-data.ts` |
| Buyer order dashboard | Partially implemented | Actual user orders, discovery and saved items; spend/open/reply metrics not authoritative; `dashboard/buyer/page.tsx:54` |
| Creator work/listing dashboard | Partially implemented | Actual creator orders/listings and management links; inactive-row RLS and earnings/analytics gaps; creator dashboard `:50` |
| Dashboard account-data isolation | Broken | Role-keyed cache may briefly expose previous account data after same-browser switch; `use-dashboard-data.ts:34`, `:110` |
| Earnings, spend, response and activity reporting | Broken | Request values/cancelled/unpaid rows and placeholders presented as metrics; buyer `page.tsx:54`, creator `page.tsx:50`, mapper `:601` |
| Shortlists and saved searches | Partially implemented | localStorage save/remove/search interaction exists; no account synchronization and preferences persist across account switches; `use-shortlist.ts`, `use-saved-searches.ts` |
| Creative brief builder | Partially implemented | Local text generation/preview; no durable save/send/copy workflow; `creative-brief-builder.tsx:8` |

## Authentication, database, and platform access

| Feature | Classification | Inspected implementation and remaining gap |
| --- | --- | --- |
| Email/password account flows | Partially implemented | Supabase signup/sign-in/sign-out/recovery exist; production signup gate and external Auth/SMTP configuration unverified; `auth-form.tsx`, `password-forms.tsx` |
| Password reset callbacks | Fully implemented | Code and hash-token callback handling and form updates; existing source regression check; `password-forms.tsx` |
| Session refresh and SSR identity | Requires improvement | Browser/server clients, verified user checks and Proxy cookie refresh exist; multiple identity caches/migration paths and runtime cookie settings need review |
| OAuth / MFA | Missing | No implemented application integration found |
| Account deletion / privacy export lifecycle | Missing | No complete user workflow found; retention tools preserve identity intentionally |
| Beta access gate | Partially implemented | Persistent grants, admin control and host gate exist; direct Supabase bypass and unknown-host behavior; beta migration and `supabase-middleware.ts` |
| Suspension enforcement | Broken | Application blocks account access, but ordinary direct DB/storage policies generally omit account-status checks; SEC-07 |
| Admin capability/RLS isolation | Broken | Older broad policies and overloads survive newer capability helpers; SEC-01/SEC-10 |
| Database migrations and release reproducibility | Requires improvement | Extensive SQL/manual runner; conflicting/incomplete runbooks, unsafe filename ordering and no version ledger; audit section 4 |
| Schema TypeScript parity | Requires improvement | Hand-maintained types omit views/relationships/new argument; no generated live schema check; `database.types.ts:821`, `:965` |
| Public profile/moderation data minimization | Broken | Safe views coexist with broad base-table access; reports/support internal notes exposed under applicable grants; SEC-11 |

## Audio, messaging, notifications, and matching

| Feature | Classification | Inspected implementation and remaining gap |
| --- | --- | --- |
| Persistent marketplace audio preview | Fully implemented | Shared HTML audio, play/pause/seek/duration/volume/errors and responsive player; `audio-player-provider.tsx:47` |
| Catalogue waveform representation | Partially implemented | Decorative CSS/seeded bars, not decoded signal peaks; `audio-preview.tsx:135`, `embedded-audio-waveform.tsx:122` |
| Collaboration waveform and timestamp comments | Partially implemented | Real WaveSurfer decoding, seek/comments and Realtime; separate player state, signed URL lifetime and nonaudio ZIP handling need work; `WaveformPlayer.tsx:47` |
| Audio preview/cover upload | Broken | Upload executes, but advertised 50 MiB/M4A contract conflicts with 25 MiB/restricted bucket rules; upload form `:88`, hardening SQL `:599` |
| Private license package upload | Partially implemented | Three packages uploaded with private tier paths; rollback/replacement/content-validation gaps and MIME disagreement; upload form `:301` |
| Collaboration version upload | Requires improvement | Accepted member private upload, note/action and cleanup on failure; no bucket size/MIME quota, resumability, or processing states; `FileUploader.tsx:20` |
| Audio processing/transcoding/watermarking | Missing | No worker/service found |
| Playlists, queues and personalized listening feed | Missing | No persistent listening library/recommendation pipeline found; existing matcher is separate |
| Marketplace/order conversation creation | Fully implemented | Real create/find, uniqueness-race recovery, buyer/artist/order context; `messaging-data.ts:116`, `:158` |
| Realtime text messaging | Requires improvement | Real text insert/read/unread and subscriptions; no pagination, complete reconnect flow or direct-write abuse controls; `use-messages.ts`, `use-conversations.ts` |
| Message attachments | Partially implemented | Table/RLS/types exist; no complete attachment upload/send/display flow found |
| Typing/presence/block/mute/offline messaging | Missing | No complete implementation found |
| Full read-receipt synchronization | Partially implemented | `is_read` persisted but message hook subscribes to inserts only and UI does not provide complete remote read receipt flow |
| Recipient notification data isolation | Fully implemented | Own-recipient policies and immutable-field protection; deployment delivery not verified; collaboration SQL |
| Collaboration notification bell | Requires improvement | Latest-20 query, Realtime, read actions and project links; Turkish-only, silent optimistic failures and no full inbox; `notification-bell.tsx:23` |
| General order/payment/message notifications | Missing | Bell/types/triggers inspected cover collaboration events; no complete platform notification workflow found |
| Push/email notification preferences | Missing | No user preference/delivery system found beyond transactional early-access email |
| JAM Match questionnaire and ranking | Requires improvement | Five-step bilingual deterministic matching/live-demo inputs and two passing tests; open-ended budget defect and sparse live signals; protected read-only scope |
| Dedicated JAM Match API / semantic inference service | Missing | No dedicated route/service/vector pipeline found; existing matching is client-side deterministic code, which need not require such a service |
| Persisted JAM Match answer/history workflow | Missing | Answers held locally in component state; no dedicated persistence found |

JAM Match classifications are findings only. No matching implementation, route, API, input-contract, or database change is authorized by this audit. Q-09 remains deferred.

## Orders, licensing, finance, and collaboration

| Feature | Classification | Inspected implementation and remaining gap |
| --- | --- | --- |
| Service order request creation | Fully implemented | Authenticated request/brief/budget insert and messaging context, narrowly scoped; `order-request-button.tsx:65` |
| Service payment and delivery completion | Broken | Request budget is not a payable license price; no service checkout UI; delivery requires paid status; Q-01 |
| Role-aware order status transitions | Partially implemented | RPC enforces roles, terminal states and expected status; direct INSERT bypass and late-event ordering remain; no revisions/acceptance/milestones |
| Three-tier beat license checkout | Partially implemented | Prices/copy/snapshots/unpaid purchase and sandbox panel exist; no live provider and legacy RPC bypass remains |
| Exclusive sale integrity | Broken | Old free-takedown RPC, multiple paid winners, seller-resettable flag; SEC-02/09/12 |
| Historical terms/file entitlement | Broken | Snapshot columns written but current terms/listing paths used in UI/download; Q-03 |
| Paid private-file access | Requires improvement | Storage paid/noncancelled/tier controls and short-lived URL exist; folder/current-listing entitlement not immutable object history |
| Sandbox payment completion | Partially implemented | Feature gate, buyer/test-card/amount checks and settlement path exist; public webhook fallback/financial integrity gaps |
| Live buyer payment provider | Missing | Factory unconditionally returns sandbox; `provider.ts:119` |
| Webhook event lifecycle | Broken | Deduplication exists, but recognized refund/payout events discarded; late failure can overwrite paid state; Q-02 |
| Payment ledger/commission/balances | Partially implemented | Minor-unit records, append-protected ledger and balance queries exist; no proven reconciliation/split allocation; fee parity/minimum require DB validation |
| Refunds/disputes/chargebacks | Partially implemented | Enums and restricted refund SQL exist; no complete provider/UI/worker lifecycle, cancellation compensation or dispute operations |
| Creator KYC and payout onboarding | Missing | Payout-account tables/types only; no provider onboarding flow |
| Payout scheduling/execution/reconciliation | Missing | Tables/types exist; no complete executor/provider/delivery workflow |
| Invoices, tax and transaction documents | Missing | No complete implementation found |
| Collaboration project workspace | Partially implemented | Project/invitation/status/member/version/comment flows; no complete accepted-contract/accounting lifecycle |
| Collaboration share agreement integrity | Broken | Concurrent aggregate checks lack project lock and accepted shares remain mutable; `schema.sql:1417` |
| Collaboration revenue allocation | Partially implemented | Delivered/paid split records exist; not connected to participant ledger/payout balances; Q-20 |

## Administration, onboarding, operations, and delivery quality

| Feature | Classification | Inspected implementation and remaining gap |
| --- | --- | --- |
| Admin console | Requires improvement | Actual protected screens/APIs/audit controls; DB bypasses, caps and partial mutation/audit consistency |
| Reporting and moderation | Partially implemented | Submission/priority/queue/resolution exist; base-field privacy, role/limiter bypass and no complete takedown/dispute service |
| Support-ticket product | Partially implemented | SQL/security foundation exists; no complete requester/admin ticket UI/API workflow found |
| Waitlist form/referrals/launch signals | Partially implemented | Real form, normalization/consent, records/referrals/counters/signals; verification/authentication defects undermine trust |
| Waitlist inbox verification | Broken | Anonymous join accepts chosen hash; anonymous verifier accepts that same hash; SEC-05 |
| Launch invites / existing-user beta conversion | Requires improvement | Admin transitions/invites/email/conversion exist; multi-step partial commits, lookup cap and no complete resend path |
| Transactional email rendering | Fully implemented | Localized escaped HTML/plain text/CID assets; six stream-transport MIME tests pass; SMTP delivery unverified |
| SMTP/outbox delivery lifecycle | Partially implemented | Inline attempts and status writes exist; no claimed retry/resend/dead-letter worker, public queue authorization flaw |
| Email outbox authorization | Broken | Anonymous unrestricted producer RPC; SEC-06 |
| Welcome and badge-earned email producers | Missing | Welcome helper unused; no connected earned-badge producer |
| Database retention tooling | Requires improvement | Preview/confirmed execute/plans/logging implemented; ordering, rollback failure logging and live schedule/restore evidence gaps |
| Storage/artifact retention tooling | Requires improvement | Reference-aware dry-run and confirmed pruning exist; execution race/revalidation and operations verification required; not executed |
| Health/readiness endpoint | Requires improvement | Public dependency/build diagnostics exist; HTTP status and readiness semantics inadequate; `api/health/route.ts:22` |
| Vercel deployment configuration | Partially implemented | Basic npm framework/build config; no verified production environment/build/migration/release evidence |
| Docker/Compose deployment | Broken | Runtime image omits public assets; Compose environment incomplete for full application; Q-11 |
| Windows/IIS deployment procedure | Requires improvement | Detailed service/proxy/scheduler runbook exists; actual deployment/configuration not verified |
| Unit/static verification | Fully implemented | Existing TypeScript/lint/test commands run successfully with installed packages; not a database/runtime guarantee |
| Executable RLS/payment integration suite | Missing | Current tests are pure/source checks; no disposable multi-role database/concurrent settlement suite found |
| Automated release CI | Missing | No tracked CI workflow found; manual checklist is not automation |
| Dependency/release reproducibility | Requires improvement | Lockfile/integrities and engine declaration exist; installed graph drifts and clean build blocked in audit environment |
| Production observability/reconciliation | Partially implemented | Health, audit/outbox/payment/run records and console errors exist; no complete tracing/error alerts/financial reconciliation loop |
| Mobile responsive layouts | Requires improvement | Grids/drawer/player/chat adaptations implemented; short-screen/keyboard/player overlap and device QA unresolved |
| Accessibility | Requires improvement | Focus/reduced motion/dialog foundations exist; select keyboard, labels/pressed state, landmarks, touch targets, contrast and screen-reader verification incomplete |

## Readiness conclusion

Preserve the working marketplace, audio, messaging, collaboration and administration foundation. Broad launch and live commerce depend first on closing direct database/RPC authorization paths, making order/payment/exclusivity/history authoritative, and establishing a reproducible release with executable isolation tests. Independent UI, cache, packaging and documentation work can run in parallel within the boundaries in the roadmap.
