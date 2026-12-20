# JAMLY UI design system

Implemented 2026-12-10. Brand line: **Make music. Together.**

## Direction

The existing Next.js application has been refined, not replaced. The design combines discovery energy (60% Pulse), clear professional workflows (30% Studio), and restrained editorial character (10%). These proportions guide emphasis, not a measurable product statistic.

- **Pulse:** a prominent search bar, electric-blue actions, playable listing cards, compact category tiles and direct discovery links.
- **Studio:** navy surfaces, visible scope/license links, readable typography, predictable controls and restrained borders.
- **Editorial:** a studio photograph, short confident copy, numbered process steps and generous section rhythm. No invented testimonials, popularity counters or decorative dashboards.

Spotify, Linear and SoundBetter inform the quality bar for music discovery, interaction clarity and professional context. Their layouts, assets and branding were not copied. Existing JAMLY wordmark, local Neue Montreal fonts and palette identity remain.

## Tokens and layout

Existing `--c-*` color values and the Tailwind token mapping were preserved, including their use by JAM Match. The new homepage layer is scoped through `.jamly-home`, `.home-shell`, `.home-section`, `.home-search`, `.home-studio`, `.home-match` and `.home-link`.

| Role                     | Existing token / rule                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| Main background          | `--c-ink`: deep near-black navy                                                                   |
| Secondary / cards        | `--c-panel`, `--c-surface`, `--c-raised`                                                          |
| Main brand accent        | `--c-blue`: electric blue                                                                         |
| Light blue highlight     | `--c-mint` (historical token name; value is blue)                                                 |
| Primary / secondary copy | `--c-text`, `--c-text-secondary`                                                                  |
| Feedback                 | `--c-success`, `--c-danger`, `--c-warning`                                                        |
| Radii                    | Existing 6 / 8 / 12 / 16px scale; pills reserved for compact labels or round playback             |
| Spacing                  | 4px basis; 12–24px component gaps; 48px mobile / 64px desktop section spacing                     |
| Page width               | Homepage maximum 1280px; 16px mobile / 24px larger viewport gutters                               |
| Controls                 | New shared controls and principal actions target at least 44px; large fields 48px                 |
| Elevation                | Existing soft/panel shadows on overlays; flat bordered content surfaces                           |
| Motion                   | 150–200ms color/focus transitions; slight artwork zoom; existing reduced-motion override retained |

Measured solid-color contrast: ink text on electric blue **5.32:1**, secondary copy on the surface token **8.23:1**, primary copy on ink **18.77:1**. These measurements cover those token pairs, not every image overlay or older screen. Blue primary buttons use ink text because small white text on that blue does not reach the same contrast target. Input placeholders now use the secondary text token.

No light-theme implementation or theme toggle was found. The existing dark theme is preserved; no nonfunctional theme switch was added.

## Reusable components

| Component                                                         | Design and interaction contract                                                                                                                                                                                          |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Button`                                                          | Existing variants/props retained; blue/ink primary, readable secondary/ghost/danger, 44px minimum sizes, disabled/loading state and `aria-busy`                                                                          |
| `Field`, `TextInput`, `TextArea`, `NativeSelect`, `CheckboxField` | Labels, hint/error associations, invalid state and consistent controls; checkbox targets enlarged                                                                                                                        |
| `UiSelect`                                                        | Existing controlled value/options API retained. Select-only combobox with active descendant, arrows, Home/End, typeahead, Enter/Space selection, Escape cancellation, Tab/outside dismissal and disabled-option skipping |
| `Card`, `CardHeader`, `Pill`                                      | Token-based surfaces, restrained borders and semantic badge tones                                                                                                                                                        |
| `Skeleton`                                                        | Shared loading primitive; homepage adds accessible loading labels without fabricated content                                                                                                                             |
| `EmptyState`, `ErrorNotice`, `SuccessNotice`                      | Clear copy and optional next action; error uses alert semantics and success uses status semantics                                                                                                                        |
| `Modal`                                                           | Unique accessible heading/description IDs, existing focus trap/restore and busy dismissal behavior, localized close label; callback stabilization avoids focus resets while typing                                       |
| `ToastProvider`                                                   | Existing API retained; localized dismissal, semantic error/success feedback and timeout cleanup                                                                                                                          |
| `Tooltip`                                                         | Describes an already named focusable control on pointer/focus, remains hoverable across its spacing gap, dismisses with Escape and associates through `aria-describedby`; used for creator audio preview                 |
| Listing card                                                      | Preserves audio/favorite/profile/license links; legible category and pricing, consistent footer and improved artwork fallbacks                                                                                           |
| Creator card                                                      | Preserves portfolio playback and storefront links; presents specialty/profile information without placeholder response, rating or completion statistics                                                                  |
| Category card                                                     | Compact icon/title/copy tile with clear navigation affordance                                                                                                                                                            |
| `SectionHeading`                                                  | Existing props retained; optional heading `id` supports labeled sections                                                                                                                                                 |

Lucide remains the icon system. Icons support labels rather than replacing accessible names. The shared decorative waveform remains decorative; this redesign does not claim it represents decoded audio amplitude.

## Homepage

1. Compact two-column hero with the official slogan, localized project description, prominent search and existing `/discover?q=` navigation. The slogan stays English as a brand line and has `lang="en"`; surrounding UX is translated.
2. Six service/category destinations using existing beats/services routes. Two columns on mobile, three on tablet and six on wide desktop.
3. A distinct JAM Match entry strip links to the existing `/jam-match` route. No matching UI is embedded, replaced or modified.
4. Featured creator presentation uses actual returned profiles and existing selection criteria.
5. Active listing discovery preserves the existing selection function. The heading says **Fresh from the community** while live engagement metrics are absent; it does not fabricate a trending ranking. Trending wording is conditional on engagement inputs being present.
6. Three concise steps explain discovery, conversation and collaboration.
7. Trust copy references available previews, visible license options, signed-in messaging and content reporting. It does not promise live payments, escrow, verified sellers or completed security remediation.
8. Separate buyer/creator calls to action and a professional, cardless footer with existing real support contacts.

The homepage no longer initializes with bundled illustrative creators/listings. A configured connection starts with skeletons, then actual data or a retry state. An unconfigured/empty catalogue gets honest empty states with useful actions. Existing demo behavior on other marketplace screens is preserved. The connected database currently includes preexisting closed-beta/test accounts and listings; those records were neither created nor altered by this task and are not presented as fabricated testimonials.

## Navigation

- Public primary destinations: Marketplace, Discover and JAM Match.
- Active signed-in workspace destinations: Messages, Orders, Favorites, publishing, dashboard, collaboration and profile.
- Orders and Favorites use the existing buyer dashboard with presentation anchors `#orders` and `#favorites`; no new route or order/favorite logic was introduced.
- Existing account hook, account status, admin flag, auth routes, sign-out handler and server/host permission enforcement remain intact. Menus are presentation, not authorization.
- Currency and language menus are available on desktop, in the mobile drawer and in the footer. Existing USD/TRY and TR/EN preference logic is retained.
- Account/preference menus support keyboard movement, outside/focus-leave dismissal, Escape and focus restoration. The mobile drawer retains focus trapping and background scroll locking. Escape closes an open nested preference menu before closing the drawer.
- Mobile/tablet navigation uses the drawer below the wide-header breakpoint. Long navigation labels do not squeeze the logo or search area.

## Modified files in this UI pass

Earlier authorization work in the worktree is separate and preserved.

| Files                                                                                | Purpose                                                                                                                       |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `src/app/page.tsx`                                                                   | Refined homepage, real-data/loading/empty/error presentation, localized content and existing discovery links                  |
| `src/app/globals.css`                                                                | Scoped homepage layout/interaction rules; readable input placeholders; original palette and reduced-motion behavior preserved |
| `src/app/dashboard/buyer/page.tsx`                                                   | Orders/Favorites anchors and formatting; data/order logic unchanged                                                           |
| `src/components/site-header.tsx`                                                     | Compact auth-aware navigation and accessible account menu                                                                     |
| `src/components/mobile-navigation-drawer.tsx`                                        | Responsive navigation, workspace links and improved initial/final focus handling                                              |
| `src/components/language-toggle.tsx`                                                 | Localized, keyboard-operable language/currency menus                                                                          |
| `src/components/site-footer.tsx`                                                     | Restrained footer, existing destinations and real support contacts                                                            |
| `src/components/listing-card.tsx`, `creator-card.tsx`, `category-card.tsx`           | Consistent discovery cards with preserved actions and truthful profile presentation                                           |
| `src/components/embedded-audio-waveform.tsx`                                         | 44px playback target and readable duration text; playback behavior unchanged                                                  |
| `src/components/section-heading.tsx`                                                 | Typographic consistency and optional heading ID                                                                               |
| `src/components/ui-select.tsx`                                                       | Accessible dropdown keyboard/focus interactions                                                                               |
| `src/components/ui/button.tsx`, `field.tsx`, `surface.tsx`, `modal.tsx`, `toast.tsx` | Reusable controls, states and accessibility refinements                                                                       |
| `src/components/ui/tooltip.tsx`                                                      | New reusable focus/pointer tooltip                                                                                            |
| `docs/UI_DESIGN_SYSTEM.md`                                                           | This design/implementation/verification record                                                                                |

No backend handler, auth hook, database migration, shared catalogue mapper, matching configuration, or JAM Match source was changed in this UI pass. No dependency or lockfile changes were needed. A formatter was fetched to a temporary directory with registry integrity verification; it was not installed into the project.

## Verification

- ESLint and TypeScript pass.
- Production Webpack build passes using the existing installed dependency graph. The prior native SWC code-signing issue was resolved with a temporary development Node copy; original application software and repository dependencies were not changed.
- All **77 existing tests** pass: 58 unit/source checks, 13 authorization route tests and six email MIME tests. No real email or payment was sent, and no migration was applied.
- Browser inspection used the production localhost preview through the available browser-control tool, with actual catalogue reads. Inspected responsive widths: 320, 390, 768, 1024 and 1440px. The final follow-up rechecked 320, 390 and 1024px after rebuilding the preview.
- Browser interactions checked search→existing discovery query, TR/EN switching, USD/TRY display, preference keyboard selection, nested Escape behavior/focus restoration, marketplace category typeahead/selection, actual audio loading/playback, and shortlist add/remove with the original state restored.
- The homepage has one main landmark, valid section labeling and no horizontal overflow in checked viewports. Skeleton-to-live transition was observed. Runtime console review found no errors or warnings in the exercised flows.
- Screenshots are stored under ignored `outputs/ui-review/`: desktop/mobile/tablet homepages, mobile/tablet drawers, tooltips and marketplace/filter views. They are QA artifacts, not production assets. The previous mobile homepage screenshot has been replaced with the final layout.

### Completed responsive follow-up

The browser connection recovered. The previous verification gap is closed: the final mobile category grid, creator anchor and tooltip behavior were inspected against the production build.

| Viewport   | Final checks and result                                                                                                                                                                                                                                                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 320 × 812  | English/Turkish homepage fits; two category columns; full Turkish page inspected through cards, process, trust, calls to action and footer. Drawer fits and traps/restores focus. Marketplace controls, listing cards and the open category dropdown fit. No horizontal overflow. |
| 390 × 844  | Final English/Turkish homepage and two-column category grid rechecked; refreshed viewport and full-page screenshots. No horizontal overflow.                                                                                                                                      |
| 1024 × 900 | English/Turkish two-column hero and three-column category grid fit. Drawer/preferences and nested Escape behavior pass. Creator anchor reaches the section; creator cards, tooltip and marketplace controls fit. No horizontal overflow.                                          |

The follow-up found and fixed one positioning conflict in `src/components/creator-card.tsx`: passing `absolute` to Tooltip conflicted with its internal `relative` class. An outer positioned wrapper now anchors the preview button at the cover's bottom right while Tooltip retains its own positioning context. Playback logic and the Tooltip API are unchanged.

Tooltip checks passed for keyboard focus, matching `aria-describedby`/tooltip IDs, Escape dismissal with focus retained, blur dismissal, pointer-only entry, movement across the gap onto tooltip text, and pointer-leave dismissal. The pointer-only test retained BODY focus, so keyboard focus did not mask hover behavior. Tooltip bounds stayed inside the cover at 320px and 1024px; preview buttons remain 44px. Runtime console review reported zero warnings/errors in these flows.

Follow-up evidence includes `home-320-en.jpg`, `home-mobile-en.jpg`, `home-mobile-tr.jpg`, `home-1024-en.jpg`, `home-1024-tr.jpg`, `drawer-320-en.jpg`, `drawer-1024-tr.jpg`, `tooltip-320-tr.jpg`, `tooltip-1024-en.jpg`, `marketplace-320-en.jpg`, `marketplace-1024-en.jpg` and `filter-320-en.jpg`. Temporary viewport overrides were reset after testing.

ESLint, the production build (including TypeScript), the separate type-check, all 77 existing tests and `git diff --check` pass after this fix. File-hash verification confirms that JAM Match, database migrations and backend/API files were not changed by this follow-up. No database operation was performed and the prepared migrations remain unapplied.

The subsequent signed-in flow review found and fixed client session-lifecycle and cold-navigation issues, added automated role/navigation checks, and rechecked anonymous dashboard/admin guards. See [SIGNED_IN_FLOW_VERIFICATION.md](SIGNED_IN_FLOW_VERIFICATION.md) for the fixes, **118 passing tests**, and the explicit live sign-in checkpoints still awaiting existing test sessions. The follow-up changes account/dashboard hooks and adds an admin session boundary while preserving server permission checks, business queries, JAM Match and the unapplied migrations.

Real-device assistive technology, forced network-error/empty states and every preexisting route were not exhaustively tested in the browser. Existing business/data-quality limitations in the audit remain separate from this visual pass. Production dependency reproducibility still needs a clean lockfile install before release.

## Marketplace commerce components

The commerce upgrade reuses these tokens and controls for product/service tabs, progressive filter disclosure, grid/list cards, four-step creator forms, genuine review states and license/package summaries. Discovery uses one column on mobile, two at 768px, three at 1024px and four at 1440px; list cards stack on small screens. Typed filter inputs commit on blur or Enter, and URL state supports browser Back. Arbitrary genres remain searchable with taxonomy suggestions. Preview waveforms use decoded audio rather than decorative seeded bars, with a neutral timeline when decoding is unavailable.

See [MARKETPLACE_UPGRADE.md](MARKETPLACE_UPGRADE.md) for the complete modified-file inventory, 249 passing automated checks, responsive measurements and security/deployment dependencies. The [follow-up verification report](MARKETPLACE_PREVIEW_VERIFICATION.md) covers checkout state, package delivery constraints and pre-upload validation fixes. These records supersede the earlier marketplace verification counts; the unapplied schema and interrupted live browser flows remain explicitly unverified.
