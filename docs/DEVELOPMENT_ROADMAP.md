# JAMLY development roadmap

Based on the read-only audit dated 2026-12-10 at revision `c6df707d62d75e30acc491f51ae37ed5f6c7ac30`.

Related: [Codebase audit and evidence](CODEBASE_AUDIT.md), [Feature classifications](FEATURE_STATUS.md).

This is a proposed implementation sequence, not a record of changes made. The audit added documentation only. Existing marketplace, profiles, dashboards, audio, messages, collaboration and admin functionality should be preserved through small scoped changes and regression evidence. No destructive data operation is part of this roadmap's execution today.

## Protected scope and implementation principles

- JAM Match logic, routes, APIs, database structures and input behavior remain unchanged. Its observed open-ended budget defect is recorded as Q-09 and deferred; it is not included in an authorized implementation batch.
- Shared catalogue/profile mappers, schema fields and signal dictionaries feed JAM Match. Treat their behavior as a protected dependency. Proposed changes need explicit scope review and matching regression evidence; they are not automatically independent.
- Keep Next.js/Supabase and the existing domain/UI foundation. A framework, backend, player, design-system or marketplace rewrite is not justified by this audit.
- Source defects are distinct from live exposure. Verify deployed grants, RPC signatures, policies, Auth settings and applied migrations before preparing database remediation. Use a disposable project for executable negative tests, not production experimentation.
- Preserve purchased history, identity, financial/audit records and working assets. Retention and migrations need preview, recoverable backups, reviewed execution and verification. Do not blindly rerun `schema.sql` or filename-sort the migration directory.
- Each implementation batch should have a concrete acceptance gate. A green lint/unit suite alone does not establish authorization, paid entitlement, concurrency, mobile usability or production readiness.

## Priority 0 — establish trustworthy boundaries before live commerce

These items block a defensible launch claim. Workstreams may proceed in parallel only where the dependency table below permits it.

| Work item | Findings / dependencies | Deliverable and acceptance gate |
| --- | --- | --- |
| R0. Reproducible audit/release baseline | Installed/locked dependency drift; SWC build environment limitation | Clean isolated locked install, supported Node toolchain, advisory report, production build and packaged asset check. Record versions; do not update the lock merely to match an unexplained local install |
| R1. Verified migration/access inventory | SQL baseline incomplete; runbooks differ; unsafe filename ordering | Dependency-ordered migration manifest and deployed read-only signature/policy/grant snapshot; disposable fresh/upgrade replay. Distinguish already-in-baseline operations and explicitly review non-idempotent migrations/backfills |
| R2. Close legacy authorization paths | SEC-01/02/04/07/10/11/12; depends on R1 and test harness | Reviewed policy/grant/RPC transition preserving valid callers. Analyst/support cannot promote themselves; buyers cannot insert paid/delivered state; suspended users cannot perform blocked actions; old purchase/status signatures cannot bypass controls; internal notes remain private |
| R3. Fail-closed payment boundary | SEC-03; independent of live provider selection | Missing/invalid provider secrets cannot produce settlement; sandbox and live environments are distinct; forged/invalid/replayed events denied; no default public signing path. Keep secrets server-only |
| R4. Isolate account caches | SEC-08; can proceed independently | User-ID-scoped cache and immediate auth invalidation/request cancellation. A→sign-out→B switch never renders A's orders/brief/profile, including slow/error responses |
| R5. Preserve monetary input values | Q-04; can proceed independently with a stable field contract | Canonical amount/editing-currency handling. No-op save preserves value across language/currency changes, async FX updates and remounts; test round-trip rounding |
| R6. Authoritative order/payment/exclusivity state | SEC-09, Q-02; depends on R2/R3 | Atomic single-winner exclusive settlement; amount/currency/status/identity validation; ordered/idempotent events; late failure cannot revert paid state; unsupported events remain visible/retryable rather than falsely processed. Test concurrent orders and retries |
| R7. Immutable purchase history and delivery | Q-03, SEC-12; depends on R2/R6 | Order-owned terms/title/price/file snapshots rendered and authorized end to end. Seller edits/unpublish cannot alter what an existing buyer bought; tier/cancellation/refund entitlements tested directly |
| R8. Secure waitlist proof and email producers | SEC-05/06; depends on R1/R2 | Anonymous callers cannot choose verification proof, mark arbitrary emails verified, or enqueue arbitrary mail. Legitimate signup/referral/invitation flow survives; direct RPC negative tests bypass UI intentionally |

R2, R6, R7 and R8 are coordinated domain changes, not independent SQL patches. Enumerate overloads and callers before retiring signatures. Table grants, permissive policies, SECURITY DEFINER code and application endpoints must agree after the migration.

A safe early release can contain R4/R5/packaging/accessibility improvements while commerce remains disabled or explicitly sandbox-only. Such a release does not clear the database/payment launch gates.

## Priority 1 — complete the marketplace's core transaction loop

| Work item | Depends on | Deliverable and acceptance gate |
| --- | --- | --- |
| R9. Creator listing lifecycle | R2/R7 | Owner can read/manage inactive unsold listings; publish/unpublish/republish works under actual RLS; cross-family category changes update required license/media state or are deliberately restricted until supported |
| R10. Align upload contracts | R1/R2; coordinate with R9 | UI and bucket sizes/MIME agree, failed multi-asset writes recover cleanly, collaboration bucket enforces limits, originals stay private. Verify all advertised formats and boundary sizes; do not promise M4A support while rejecting it in storage |
| R11. Service quote/payment/fulfillment | R6/R7/R9 | Authoritative agreed amount/currency and payable checkout, brief/delivery/revision/acceptance semantics. Buyer requests → creator agrees → buyer funds → creator delivers → buyer accepts/refunds according to defined policy; no forged state and no unpaid delivery |
| R12. Reliable transactional email | R8 | Trusted transactional producers, claimed jobs, idempotent retry/backoff/dead-letter status, resend verification/invitation, accurate sent state and correct packaged CID assets. SMTP failures recover without duplicate sends; tests use local transports/stubs |
| R13. Atomic admin workflows | R2/R8/R12 | Conversion/invite/status/audit steps either commit coherently or expose recoverable partial state; audit failures are not ignored; existing-user lookup scales beyond current cap; role-change input defaults cannot accidentally grant access |
| R14. Financial reconciliation | R6/R7/R11 | Payment/order/ledger/refund/balance reconciliation and exception queue. Confirm SQL/TypeScript commission parity in isolated PostgreSQL, cap/define fees for tiny orders, reconcile all minor units and reject invalid net amounts |
| R15. Reproducible deploy/readiness | R0/R1; packaging portion independent | Final Docker image contains public/font/email assets and complete build/runtime configuration; distinct liveness/readiness; missing required backend configuration fails release checks; verify Vercel or self-hosted target rather than assuming both |

Production payments must follow these integrity gates. Provider selection is a product/operations decision requiring supported markets, settlement currencies, onboarding, refunds/disputes, fees and payout behavior to be researched at implementation time. This audit does not assume a currently available provider or make a legal/financial determination.

### Live payment activation milestone

Implement a provider adapter and provider-native onboarding only after R2/R3/R6/R7/R11/R14. A complete milestone includes hosted/tokenized checkout, trusted webhook verification/freshness, payment-ID/order binding, idempotency/concurrency, refunds and losing-exclusive compensation, disputes, creator account requirements, payout execution, reconciliation, operational failure handling and clear receipts. A provider SDK alone is not the milestone. Do not send real card data through the sandbox form.

Collaborator payouts additionally require R20 below. Keep any unsettled or incomplete finance capability explicitly unavailable; do not describe ledger rows as completed payouts.

## Priority 2 — trustworthy product signals, scale, and usability

| Work item | Depends on | Deliverable and acceptance gate |
| --- | --- | --- |
| R16. Truthful dashboards/reputation | R6/R11/R14 for financial metrics | Separate requests, open statuses, paid gross, fees/net, earned revenue, and cancelled/refunded orders. Unknown analytics/response/rating display as unknown. Review model and verified-purchase review workflow before reputation claims |
| R17. Catalogue query/filter contracts | R2/R9; protected JAM Match dependency review for shared fields | Fix catalogue-only maximum/verified-filter behavior, then bounded server filtering/projections/pagination. Do not silently extend shared mapper/schema signal behavior; preserve explicit demo functionality |
| R18. Messaging/notification reliability | R2; notification money events depend on R6 | Cursor message history, targeted Realtime updates, reconnect/backfill, reliable read state and delivery errors. Then attachment validation, block/mute and platform event notifications/preferences. Private thread access and abuse controls tested |
| R19. Account-backed saved work | R2/R17 | Account-scoped shortlist/saved-search and durable brief contracts, migration of local state where intended, no cross-account leakage; shared catalogue changes require protected-scope review |
| R20. Collaboration agreements/accounting | R2/R6/R14 | Lock project for aggregate share changes, version accepted split agreements, define consent/change rules and allocate ledger balances in minor units. Concurrent share edits never exceed the defined total; refunds/reversals reconcile per participant before payout |
| R21. Mobile/accessibility/design consistency | Selected visual fixes independent; transaction regression after R11 | Keyboard/select/label/landmark/touch/contrast fixes, localized collaboration/notifications, short-screen chat/player/keyboard behavior. Screenshot/interaction matrix across sizes, TR/EN, zoom and auth roles; preserve existing focus traps/reduced motion |
| R22. Runtime performance/observability | R15 baseline; query work R17/R18 | Measure route bundles, Web Vitals, upload/decode memory, SQL plans/latency and egress. Add structured error/trace/correlation and alerts; tune intent-aware prefetch/caching based on measurements |
| R23. Operational retention confidence | R1/R2/R15 | Durable failure logging, reference revalidation before storage deletion, scheduled dry-run evidence, restore drill and alerts. Prove identities/history/paid objects/audits survive. Do not turn on destructive schedules from documentation alone |
| R24. FX/read models/metadata | FX caching and metadata can proceed independently | Cached quote with freshness/failure semantics; trustworthy display conversion; bounded admin lists/filter-before-limit; per-entity metadata and inventory sitemap outside JAM Match routes |

Scale changes should follow measured bottlenecks. Do not introduce microservices, a separate search engine, a new state library, or a replacement player merely because they might be useful later.

## Priority 3 — expand toward JAMLY's long-term identity

These are future product capabilities, not launch-readiness fixes. Define requirements and success measures before implementation.

- **Professional marketplace depth:** service packages, proposals, milestones/revisions, verified reviews, availability/portfolio depth, clear scope and transaction documents; depends on reliable service orders and reputation evidence.
- **Accessible creator commerce:** smoother publishing, resumable processing, account-backed collections/briefs, useful search and transparent license comparison; depends on upload and catalogue integrity.
- **Music discovery:** genuine waveform peaks, listening collections/queues, followed-creator feed and relevant recommendations backed by consented reliable events; depends on analytics, bounded catalogue reads and media processing. Existing preview playback should remain usable throughout.
- **Trust and operations:** complete support/disputes, account privacy/deletion/export and data-retention policy, global localization and tested onboarding. Legal/market requirements need separate current review.
- **JAM Match evolution:** no changes are queued in the current scope. Revisit only with separate explicit authorization, a fixed baseline, agreed success measures and dedicated regression evidence. Do not fold Q-09 or shared signal/schema changes into unrelated work.

## Improvements that can safely proceed independently

“Independent” means a future small implementation can avoid changes to the listed protected domains. It does not mean zero testing or approval to implement during this audit.

| Track | Safe boundary | Required verification / caution |
| --- | --- | --- |
| Documentation/runbook reconciliation | Documentation only | Source-cited migration dependency graph; do not execute it as part of editing docs |
| Disposable integration harness and CI | Test/build tooling only | No production secrets/data/migrations; ensure scripts cannot default to a live target |
| Account cache isolation | Dashboard/auth cache lifecycle | Slow A→B account switch, sign-out and stale-response cases; no JAM Match behavior change |
| Currency editor integrity | Editor monetary state/conversion | No-op and currency/rate-change round trips; preserve canonical persisted prices |
| Docker static asset packaging | Image build/runtime asset copies | Font/favicon/logo/CID files resolve in final container; no environment values in logs/images |
| Readiness/liveness semantics | Health endpoint/deployment probes | Missing/down backend states represented accurately; avoid exposing private diagnostics |
| Focused accessibility/localization | Labels, keyboard/focus and text in existing screens | Component interaction tests and viewport QA; preserve matching questions/routing/logic |
| Admin list pagination/projections | Admin query/read surfaces | Filter before cap, stable pagination, exact access/capability tests; no schema or financial transition changes |
| FX caching and observability | Quote endpoint/telemetry | Freshness/fallback behavior and no secret/PII logging; avoid changing stored-price meaning |
| SEO outside protected matching | Metadata, public catalogue/profile sitemap | Canonical URLs, private-route exclusion, correct missing entities; no JAM Match route changes |

These tracks can run alongside authorization/commerce investigation with separate ownership and small reviewable changes. Shared files still require merge coordination. Avoid simultaneous edits to central helpers unless interfaces and ownership are explicit.

## Coupled work that must be coordinated

| Coupled area | Why isolated changes are unsafe |
| --- | --- |
| RPC/policy cleanup | Overloads, grants, RLS, triggers and API/browser callers jointly define the authorization boundary |
| Exclusivity/payment/refund/order transitions | Money may settle before local conflict handling; require compensation, idempotency and one state model |
| Purchased files/terms/history | Order snapshots, object retention, storage policy and UI/download all must agree |
| Service/Beat transitions | Category, license type, prices, package requirements, order history and storefront labels are linked |
| Waitlist proof/email retries | A worker on public enqueue amplifies abuse; secure producer and proof issuance first |
| Collaboration shares/payouts | Agreement consent, concurrent totals, ledger allocation, refund reversal and recipient onboarding must reconcile |
| Shared catalogue/profile input changes | Existing JAM Match uses these inputs; matching behavior can change without editing its own file |
| Retention execution | Database references, purchased objects, grace periods, storage deletion and durable audit must be verified together |

## Release gates and recommended order

1. **Baseline gate:** exact locked dependency install/build, reconciled migration order, disposable test target and tracked-file/change evidence.
2. **Access gate:** no privilege escalation, obsolete RPC bypass, forged paid insert, arbitrary verification/enqueue, internal-field exposure or forbidden suspended-account write under direct-client tests.
3. **Commerce gate:** one exclusive winner, immutable purchase history, service funding/delivery, ordered/replayed events, reconciled fees/refunds/ledger, trusted configuration; real provider activation only after its complete workflow passes.
4. **Product gate:** accurate metrics, discoverable inventory, recoverable publishing/email/messages and usable buyer/creator/admin flows on mobile/keyboard.
5. **Operations gate:** packaged production assets, correct readiness, monitoring, backups/restore and reviewed retention scheduling.
6. **Growth gate:** reviews, advanced discovery, collaboration payouts and wider marketplace depth, without altering protected JAM Match behavior.

Do not use green source-string tests or historical audit claims to waive these gates. Capture runtime evidence on the release revision, document remaining limits, and preserve the existing working product while each scoped improvement is delivered.
