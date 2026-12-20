# Marketplace follow-up verification

Reviewed 2026-12-11. Scope: listing details, checkout and creator wizard regressions. JAM Match and all migration files remain unchanged; no migration was applied.

## Browser outcome and scope

The preview browser became reachable again and the existing tabs were discoverable. The local production server started successfully at `http://127.0.0.1:4380` using the final commerce build. Navigation was then rejected by the browser's origin permission gate because access was declined. The user explicitly chose **“Continue with code and automated checks only.”** No alternate origin, browser surface or network mechanism was used to bypass that denial.

Consequently this follow-up does not claim fresh live detail, checkout, file-picker or wizard screenshots. The earlier responsive screenshots and measurements remain recorded in [MARKETPLACE_UPGRADE.md](MARKETPLACE_UPGRADE.md). The interrupted live checks are still pending. No live account, listing, order, payment or storage object was created by this follow-up.

## Regressions fixed

### Creator wizard

- Service package delivery and revision inputs now use the correct integer step bases and bounds. Previously a delivery minimum of `0.01` with a step of `1` made valid whole-day values fail native HTML validation. Delivery supports 1–365 days and revisions 0–100.
- Complete publication validation runs before authentication, storage transfer and persistence. Incomplete FAQ entries or unnamed/invalid packages previously survived the early draft-mode check, allowing a large upload before the later save rejected them. Selected media is represented only by temporary local validation markers; the persisted payload is rebuilt from actual uploaded references.
- Existing draft behavior, media retention and immutable upload rollback remain supported. Regression tests cover valid product/Beat creation as well as rejected publication before any transfer.
- A wizard that unmounts during the final private-storage preflight cannot dispatch a save or publish-status change afterward. Fresh uploads are rolled back safely when that retired save is cancelled.

### Checkout and detail boundaries

- Checkout results are tagged with their listing ID. Navigating to another listing immediately hides the old checkout, and invalid/nonexistent routes cannot retain the previous listing. Configured live UUIDs take precedence over bundled examples. Account changes and logout invalidate pending listing responses; repeated sign-in events for the same identity retain the working page.
- Query-only product package navigation resets selected package, displayed price, license acceptance and pending operations. Unknown packages still fail closed instead of silently purchasing the base option.
- Product payment acknowledgements are tied to the exact order and operation generation. An old order's callback cannot mark a later order paid, including an A → B → A account sequence. Restricted and unverifiable accounts get localized explanatory states instead of being mislabeled as signed out.
- Legacy Beat tier controls remain fixed during order creation, so the visible license/price cannot change underneath a pending purchase. Existing three-tier pricing and agreement copy remain unchanged.

## Verification approach

Tests execute the actual TypeScript components, event handlers and helpers with controlled authentication, navigation, persistence and storage boundaries. They cover route changes, stale promises, consent, package/tier selection, payment callbacks, wizard validation and media payloads. They do not substitute for real browser constraint validation, deployed RPC execution or authenticated RLS/storage role tests.

The detail page retains its previous identity-aware listener refinement: repeated same-user sign-in events do not restart loading, while account changes and logout retire old responses. Existing detail tests also cover live UUID precedence, genuine reviews, related-listing visibility and model-specific purchase/custom-offer actions.

## Files and checks

| Implementation                               | Regression coverage                      |
| -------------------------------------------- | ---------------------------------------- |
| `src/components/commerce-listing-wizard.tsx` | `tests/listing-wizard-flow.test.ts`      |
| `src/components/product-checkout.tsx`        | `tests/product-checkout-session.test.ts` |
| `src/components/license-checkout.tsx`        | `tests/license-checkout-session.test.ts` |
| `src/app/checkout/[id]/page.tsx`             | `tests/checkout-route.test.ts`           |

The existing listing detail implementation is checked through `tests/commerce-detail.test.ts`; the domain, marketplace filtering, private delivery and upload tests remain part of the full suite.

- Full suite: **249 checks pass** — 58 existing unit/source checks plus 191 Node test cases, with no failures or skips.
- Focused coverage: 53 detail/checkout tests and 34 creator draft/form/upload tests pass.
- Standalone TypeScript check passes.
- Full repository ESLint and the production webpack build pass.
- `git diff --check` passes; no dependency or environment configuration was changed.
- Hash verification covers all 38 protected JAM Match/configuration/migration files, with no changes.

## Remaining live checks

1. When preview access is allowed, verify real listing detail loading, previews, creator/profile links, licenses, review states and related listings.
2. Verify checkout tier/package choices and anonymous/owner/restricted-account states; use an approved test account and sandbox data for order/payment actions.
3. Walk all four wizard steps with local image/audio/ZIP selection, native browser validation, draft restore and responsive layouts.
4. After separate migration review and staging deployment, verify authenticated creation/edit/publish/archive and paid delivery with buyer/creator/outsider roles. The migration remains unapplied here, so these database behaviors are not certified as deployed.
