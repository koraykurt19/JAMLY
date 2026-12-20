# Music commerce migration review

Prepared 2026-12-10. **Not applied.** Existing P0 migration files, JAM Match, live rows and storage objects were not rewritten by this work.

## Deployment dependency

`20261210000400_music_commerce.sql` requires the reviewed P0 authorization migrations and the existing payment, security-hardening and badge baseline. Its preflight refuses a baseline without the active-actor helper, order insert guard and restrictive actor policy. This does not attest that historical rows were honest: review `supabase/review/music_commerce_preflight.sql` separately, especially paid flags without matching payment records and missing/malformed purchase snapshots.

Do not blindly replay the migration directory: the existing audit records historical ordering dependencies. This migration is transactional and adds tables, projections, indexes, functions and policies. It does not drop tables/columns, delete records, backfill purchase snapshots, overwrite paid files, or apply itself. A repeat application is not an idempotent deployment strategy; use a reviewed migration ledger/release process.

## Models and compatibility

- Existing `listings` IDs, legacy category enums and beat price/file fields remain. New `commerce_listing_details` records add product/service categories, draft/published/archived status and editable package/license/FAQ metadata. Generic products use a compatible Beat base row while their explicit commerce category controls their UI and checkout.
- The save RPC validates the initiating creator identity, current ownership, current account state, fields, minor-unit prices and existing owned media/assets. It atomically saves the base row and extension. Conflict updates also check ownership to close a concurrent first-insert race.
- Incomplete server drafts retain unfinished package/FAQ fields. Their base rows are inactive and a restrictive visibility ceiling prevents legacy reads or direct `is_active` edits from exposing them. Historical order participants retain existing base-row access after archive; advanced hidden metadata is still owner scoped.
- Schema absence is a distinct capability failure. Legacy reads remain available; advanced save/review/purchase operations fail clearly. A 30-second client-scoped availability cache avoids repeated missing-extension requests and stores no identity or listing data.

## Trusted commerce boundaries

- Public catalogue projection excludes private delivery references and buyer/payment identities. Verification comes from current unrevoked, unexpired verification badges. Reviews and popularity use actual eligible records; popularity is completed settled-order count, not invented play/save events.
- Settlement proof requires both the order state and a trusted paid payment row whose amount in minor units and currency exactly match the captured license price. This proof gates direct storage/RPC deliveries, genuine review insertion/eligibility/visibility and public completed-order aggregates.
- Generic product purchases derive price, selected package, license terms and delivery path from stored records. They bind acceptance to the initiating buyer and capture immutable terms/path/title snapshots. The legacy Beat RPC rejects generic products and validates accepted EN/TR Beat agreements against the exact existing standard templates before storing a server-built snapshot. Pending-order reuse also matches price, path, title and terms.
- Reviews are one per own paid, delivered order. A trigger independently enforces this invariant. Browser roles cannot directly insert/update reviews or read their private order IDs; public reads use an explicit projection.
- Paid packages remain in the private `license-deliverables` bucket. Restrictive policies cap surviving permissive policies, reject object updates, require settled exact-snapshot reads and protect referenced objects from deletion. File replacement creates a new immutable version rather than overwriting a previous buyer's package.
- **Snapshotless historical purchases fail closed.** There is no fallback to today's mutable listing package. Repair only from reliable evidence of the originally purchased asset after explicit review; no automatic backfill is supplied.

## Search, upload and operational limits

Search is paginated with a maximum 48 returned records. Numeric/text filter payloads are validated, integer ranges are normalized and reverse bounds are handled. The listing full-text predicate uses the same immutable expression as its GIN index; creator text has a separate indexed expression. Actual planner choice, especially through the public security-barrier view and creator OR, requires staging `EXPLAIN (ANALYZE, BUFFERS)` and load measurements. No measured scale claim is made.

Preview constraints remain 25 MiB MP3/WAV/WebM; paid packages allow MP3/WAV/ZIP up to 500 MiB. The frontend normalizes ZIP MIME and uses bounded preview validation. This is not a malware scan, content-rights audit, transcoding pipeline or proof that a creator's preview is shorter than their original. Storage limits and private bucket state must be verified before enabling paid delivery.

## Verification performed

- Domain/persistence tests run against actual application helpers with controlled client boundaries; no live database writes, credentials, messages, payment charges or migrations are used.
- SQL parsed with temporary **pglast 7.25** using both `parse_sql` and `parse_plpgsql`; the parser is outside the project, under `/tmp/jamly-sql-parser`, and is not a dependency.
- `supabase/tests/music_commerce_contract.sql` supplies read-only post-deployment catalogue/grant assertions. It is prepared, not executed. Authenticated RLS/storage role isolation and real transactional creation/editing still require a reviewed staging deployment and existing test sessions.

The temporary parser checks grammar, not deployed schema compatibility, grants, data integrity or query performance. These limitations are separate from successful TypeScript/lint/unit/build checks recorded in the main implementation report.
