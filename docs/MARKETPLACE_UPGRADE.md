# JAMLY music commerce upgrade

Implementation reviewed 2026-12-11. Database migrations remain **unapplied**. JAM Match implementation, routes, configuration and database structures are unchanged.

## Delivered application behavior

JAMLY now distinguishes ready-made products (beats, sample packs, loops, instrumentals, MIDI and recorded vocals) from custom services (mixing/mastering, custom beats, vocal recording, songwriting, jingles, session musicians, sound design and production). Existing listing IDs, routes and legacy Beat license tiers remain supported.

Discovery uses a four-column grid at wide desktop widths, responsive grid/list modes and server pagination of 24 records. Artwork, creator profile links, favorites, prices and applicable musical/delivery metadata share existing components. Waveforms derive from decoded preview amplitudes while playing; unavailable, oversized or cross-origin decoding uses a neutral seek timeline rather than fabricated waveform data. Decoding is bounded and cached.

URL-backed filters cover model, category, genre, subgenre, price, BPM, key, delivery, rating, location, vocal type, formats, license and actual verification. Incompatible fields clear when switching model/category. Sorting supports relevance, completed settled-order popularity, newest, price and genuine ratings. Prices are stored and filtered in USD; currency conversion is presentation only. Saved searches retain the expanded query and support older saved entries.

Details expose descriptions, genuine creator information, portfolio links, applicable package comparisons, licenses, revisions, delivery, formats, FAQ, related listings and existing contact/custom-offer flows. Public review counts/averages and verification require trusted database evidence. No reviews, sales, verification or testimonials were invented.

The creator wizard provides four steps, conditional fields, local account-scoped text drafts, remote drafts, validation, image/audio previews, actual transfer progress, pricing/license/package/FAQ configuration and publish/unpublish/archive controls. New assets use immutable owner/listing/version paths. Failed saves roll back only fresh objects after checking whether a lost response actually committed them; unknown commit state preserves files. ZIP MIME normalization, real bucket limits and private delivery preflight fix the previous upload mismatch. Existing edits preserve media unless a replacement is selected. Captured currency rates prevent background exchange-rate refreshes from silently repricing a draft.

## Deployment and compatibility

Review [the migration notes](MUSIC_COMMERCE_MIGRATION_REVIEW.md), [the additive migration](../supabase/migrations/20261210000400_music_commerce.sql), [read-only preflight](../supabase/review/music_commerce_preflight.sql) and [post-deployment contract checks](../supabase/tests/music_commerce_contract.sql). The reviewed P0 authorization baseline is a dependency. Historical migration ordering still requires review; do not replay the directory indiscriminately.

Before that deployment, the app keeps bounded legacy discovery, legacy creation/editing and existing Beat checkout. Advanced filters explicitly report unavailable metadata rather than silently ignoring a requested trust filter. Creators can prepare a new-model browser draft; saving/publishing the advanced model is disabled until its schema exists. Signed-out draft preparation is explicitly local, does not upload files or publish records, and does not transfer automatically into another account.

Generic products retain a compatible legacy base category but use explicit commerce metadata for display, checkout and delivery. Service ordering continues through existing custom-offer/order-request flows; this work does not introduce service-package instant checkout or change those business rules. Existing payment infrastructure remains the sandbox adapter: no production processor, payout integration or live charge capability is claimed.

## Security and paid delivery

- The save and purchase RPCs validate initiating identity, active accounts, ownership, fields and server-owned prices. Public projections exclude private file paths and payment identities. Reviews require an own settled, delivered purchase and cannot be fabricated through client metadata.
- Paid objects remain in `license-deliverables`. The frontend checks the actual bucket through an authenticated server endpoint before transfer/purchase. Read-only inspection of the connected storage configuration confirmed that this bucket is private, with a 500 MiB limit; preview and artwork buckets remain public by design with separate limits.
- Downloads require order participation, noncancelled paid state, a matching trusted settlement amount/currency, and the immutable delivery snapshot. They receive a 60-second signed private URL, with no public URL fallback. An archived/currently edited listing cannot substitute today's file or terms for the purchased version. Snapshotless historical purchases fail closed pending evidence-based repair.
- Restrictive storage policies cap older permissive grants, deny overwrite and protect referenced objects. New restrictive listing visibility keeps drafts private while retaining historical participant access. These prepared database protections need authenticated staging role tests after review; syntax parsing alone cannot prove deployed RLS behavior.
- Account switches, sign-out and restrictions retire pending checkout/review/editor work and hide prior account payment UI. Authenticated database RPCs independently bind mutations to the captured buyer or creator.

## Modified implementation areas

| Area                   | Files                                                                                                                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Models and persistence | `src/lib/listing-commerce.ts`, `commerce-data.ts`, `database.types.ts`, `types.ts`, `supabase-data.ts`                                                                                                                                                                                            |
| Discovery              | `src/lib/marketplace-search.ts`, `use-saved-searches.ts`; `src/components/marketplace-explorer.tsx`, `marketplace-page-content.tsx`, `listing-card.tsx`; category links in `src/app/page.tsx`                                                                                                     |
| Preview audio          | `src/lib/audio-waveform.ts`, `use-audio-waveform.ts`; `src/components/audio-preview.tsx`, `embedded-audio-waveform.tsx`                                                                                                                                                                           |
| Detail and reviews     | `src/components/listing-detail-view.tsx`, `listing-reviews.tsx`; `src/app/listing/[id]/page.tsx`                                                                                                                                                                                                  |
| Creator tools          | `src/lib/listing-wizard.ts`, `listing-uploads.ts`; `src/components/commerce-listing-wizard.tsx`, upload/editor/visibility wrappers and legacy variants; upload and creator dashboard/edit pages                                                                                                   |
| Checkout and delivery  | `src/components/product-checkout.tsx`, `license-checkout.tsx`, `license-delivery-panel.tsx`; checkout/order pages; `src/lib/purchased-license.ts`, `commerce-security-client.ts`, `server/commerce-access.ts`; new `/api/commerce/storage-policy` and `/api/commerce/orders/[id]/download` routes |
| Database review        | `supabase/migrations/20261210000400_music_commerce.sql`, `supabase/review/music_commerce_preflight.sql`, `supabase/tests/music_commerce_contract.sql`                                                                                                                                             |
| Regression tests       | `tests/commerce-*.test.ts`, `listing-*.test.ts`, `license-checkout-session.test.ts`, `product-checkout-session.test.ts`                                                                                                                                                                           |

Existing design-system tokens, bilingual EN/TR presentation, light/dark theme, routes and player coordination are reused. No dependency or environment-variable values were changed or exposed. Earlier audit, authorization and interface work in the working tree is preserved.

## Verification

The full suite now passes **249 checks** (58 existing suite assertions and 191 Node test cases), including detail, checkout and wizard regressions. Repository ESLint, standalone TypeScript and the production webpack build pass. The follow-up fixes and verification limits are recorded in [MARKETPLACE_PREVIEW_VERIFICATION.md](MARKETPLACE_PREVIEW_VERIFICATION.md). SQL syntax parsing passed for the prepared migration (76 statements / 16 PL/pgSQL results), preflight and contract scripts. No script was executed against the database.

The production preview was inspected through the connected browser using the actual existing three-listing catalogue:

| Check                       | Observed result                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1440px grid                 | Four available columns; three real listings, no filler records; no horizontal overflow                                                                                   |
| 1024px grid/list            | Three grid columns; list artwork/content columns fit; no horizontal overflow                                                                                             |
| 768px grid                  | Two columns; no horizontal overflow                                                                                                                                      |
| 390px grid/list             | One-column grid and stacked list; no horizontal overflow                                                                                                                 |
| 320px filters/grid          | Search, filter controls, sorting and view buttons fit; no elements extend horizontally outside the viewport                                                              |
| Sorting/view URL            | `sort=price_asc&view=list` updates through UI controls                                                                                                                   |
| Conditional filters/history | Service selection removes BPM fields; delivery selection updates URL; browser Back restores the previous filter; clear resets filters                                    |
| Deployment compatibility    | Existing catalogue remains visible; unsupported delivery/trust filters produce an explicit capability notice and do not broaden results                                  |
| Audio                       | Existing real preview starts, duration/progress/seek controls appear, pause and close work; decoded waveform output was not separately confirmed in this browser session |
| Creator preparation         | Anonymous opt-in, product/category selection, required overview fields, local text-draft notice and media-step controls verified                                         |

The browser transport disconnected while testing the native file chooser. Consequently image/audio selection, the remaining wizard steps and final detail/checkout navigation were not completed as live browser checks. The full wizard creation/edit/archive handlers, file validation/transport/rollback, detail rendering, review eligibility, checkout session isolation and private downloads are covered by controlled tests; this is separate from real browser or deployed database execution. The initial detail navigation remained on a loading notice before the browser stalled; a focused auth-event refinement prevents redundant same-user sign-in events from restarting that load. Recheck the final detail page in a fresh browser after restoring the connection.

The follow-up recovered browser connectivity, but its origin permission gate rejected local preview access. The user then chose code and automated checks only. [The follow-up report](MARKETPLACE_PREVIEW_VERIFICATION.md) documents the additional checkout/wizard fixes and test coverage; it does not close the outstanding live browser or staging checks.

Captured screenshots: `/tmp/jamly-commerce-ui/marketplace-1440.jpg`, `marketplace-1024-list.jpg`, `marketplace-320.jpg`. The viewport measurements above come from rendered DOM geometry, not only CSS inspection.

Live database creation/edit/publish, transactional RPC execution, role-based RLS/storage isolation and query plans require a reviewed staging deployment and existing signed-in test sessions. They were not represented as successful live end-to-end checks while the required migration remains unapplied. Controlled component tests exercise the actual wizard, editor, upload, persistence, purchase, review and download implementations with isolated boundaries.
