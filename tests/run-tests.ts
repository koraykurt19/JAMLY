import { renderEmail } from "../src/lib/server/mailer";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { creators, listings } from "../src/lib/data";
import {
  categoryLabels,
  deliverySpeedLabels,
  jamMatchCategorySignals,
  listingCategories
} from "../src/lib/marketplace-config";
import {
  canUseProfileHeadline,
  isJamlyFounderAccount,
  isReservedFounderHeadline,
  JAMLY_FOUNDER_HEADLINE
} from "../src/lib/profile-policy";
import { findJamMatches } from "../src/lib/jam-match";
import { sanitizeExternalUrl, socialLinksFromRecord } from "../src/lib/social-links";
import {
  foundingTierFor,
  buildReferralUrl,
  normalizeEmail,
  normalizeReferralCode,
  sanitizeLaunchSignal,
  normalizeUsername,
  validateWaitlistSubmission
} from "../src/lib/waitlist";
import {
  allocateByPercentage,
  calculatePlatformFee,
  fromMinorUnits,
  toMinorUnits
} from "../src/lib/money";
import {
  allowedOrderTransitions,
  grantsDeliveryEntitlement,
  isTerminalOrderStatus
} from "../src/lib/order-status";
import { defaultPriorityFor, validateReport } from "../src/lib/reports";
import { sortBadgesForProfile, type ProfileBadge } from "../src/lib/badges";
import { assertUuid, sanitizeSearch } from "../src/lib/server/admin";
import { roleHas } from "../src/lib/admin-client";
import { createMailto, JAMLY_EMAILS } from "../src/lib/jamly-contacts";
import {
  allowedWaitlistTransitions,
  canTransitionWaitlistStatus,
  isAdminMutableWaitlistStatus,
  waitlistIntentBucket,
  waitlistIntentScore
} from "../src/lib/waitlist-admin";
import { betaAllowedHandleSet, isHandleBetaAllowed } from "../src/lib/beta-access";
import { planArtifactPrune } from "../src/lib/artifact-retention";
import {
  extractStorageReference,
  planStorageRetentionAudit
} from "../src/lib/storage-retention";
import { profileReadiness } from "../src/lib/profile-readiness";
import { opsRunHealth } from "../src/lib/ops-run-health";
import {
  formatSandboxCardInput,
  formatSandboxExpiryInput,
  validateSandboxPaymentMethod
} from "../src/lib/sandbox-card";

type TestCase = {
  name: string;
  run: () => void;
};

const retentionMigrationSql = () =>
  readFileSync(resolve(process.cwd(), "supabase/migrations/20260828_retention_controls.sql"), "utf8");
const retentionRunLogControlsSql = () =>
  readFileSync(
    resolve(process.cwd(), "supabase/migrations/20260828_retention_run_log_controls.sql"),
    "utf8"
  );
const retentionPlanActionSql = () =>
  readFileSync(
    resolve(process.cwd(), "supabase/migrations/20260828_admin_retention_plan_actions.sql"),
    "utf8"
  );
const betaAccessSql = () =>
  readFileSync(
    resolve(process.cwd(), "supabase/migrations/20260828_beta_access_controls.sql"),
    "utf8"
  );
const waitlistLaunchSignalSql = () =>
  readFileSync(
    resolve(process.cwd(), "supabase/migrations/20260828_waitlist_launch_signal.sql"),
    "utf8"
  );
const adminRetentionApiSource = () =>
  readFileSync(resolve(process.cwd(), "src/app/api/admin/retention/route.ts"), "utf8");
const adminRetentionPanelSource = () =>
  readFileSync(resolve(process.cwd(), "src/components/admin/retention-panel.tsx"), "utf8");
const accountStatusApiSource = () =>
  readFileSync(resolve(process.cwd(), "src/app/api/account/status/route.ts"), "utf8");
const accountProfilePageSource = () =>
  readFileSync(resolve(process.cwd(), "src/app/account/profile/page.tsx"), "utf8");
const currentAccountHookSource = () =>
  readFileSync(resolve(process.cwd(), "src/lib/use-current-account.ts"), "utf8");
const appLayoutSource = () =>
  readFileSync(resolve(process.cwd(), "src/app/layout.tsx"), "utf8");
const jamlyLogoSource = () =>
  readFileSync(resolve(process.cwd(), "src/components/jamly-logo.tsx"), "utf8");
const earlyAccessPageSource = () =>
  readFileSync(resolve(process.cwd(), "src/components/early-access-page.tsx"), "utf8");
const robotsSource = () =>
  readFileSync(resolve(process.cwd(), "src/app/robots.ts"), "utf8");
const sitemapSource = () =>
  readFileSync(resolve(process.cwd(), "src/app/sitemap.ts"), "utf8");
const supabaseMiddlewareSource = () =>
  readFileSync(resolve(process.cwd(), "src/lib/supabase-middleware.ts"), "utf8");
const supabaseClientSource = () =>
  readFileSync(resolve(process.cwd(), "src/lib/supabase.ts"), "utf8");
const applySupabaseMigrationSource = () =>
  readFileSync(resolve(process.cwd(), "scripts/apply-supabase-migration.mjs"), "utf8");
const smokeBetaGateSource = () =>
  readFileSync(resolve(process.cwd(), "scripts/smoke-beta-gate.mjs"), "utf8");
const passwordFormsSource = () =>
  readFileSync(resolve(process.cwd(), "src/components/password-forms.tsx"), "utf8");
const mailerSource = () =>
  readFileSync(resolve(process.cwd(), "src/lib/server/mailer.ts"), "utf8");
const adminWaitlistStatusRouteSource = () =>
  readFileSync(resolve(process.cwd(), "src/app/api/admin/waitlist/[id]/status/route.ts"), "utf8");
const adminWaitlistConvertRouteSource = () =>
  readFileSync(resolve(process.cwd(), "src/app/api/admin/waitlist/[id]/convert/route.ts"), "utf8");
const sandboxPaymentRouteSource = () =>
  readFileSync(resolve(process.cwd(), "src/app/api/payments/sandbox/complete/route.ts"), "utf8");
const adminWaitlistRouteSource = () =>
  readFileSync(resolve(process.cwd(), "src/app/api/admin/waitlist/route.ts"), "utf8");
const adminWaitlistPanelSource = () =>
  readFileSync(resolve(process.cwd(), "src/components/admin/waitlist-panel.tsx"), "utf8");
const retentionSelfReadSql = () =>
  readFileSync(
    resolve(process.cwd(), "supabase/migrations/20260828_profile_retention_self_read.sql"),
    "utf8"
  );

const uiSourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = resolve(dir, entry);
    const stats = statSync(path);
    if (stats.isDirectory()) return uiSourceFiles(path);
    return /\.(ts|tsx|mjs|md)$/.test(path) ? [path] : [];
  });

const tests: TestCase[] = [
  {
    name: "early access emails render localized HTML and plain text without exposing markup",
    run() {
      for (const locale of ["tr", "en"] as const) {
        for (const template of ["waitlist_verification", "waitlist_welcome", "waitlist_invite"] as const) {
          const email = renderEmail({ template, locale, to: "listener@example.com", subject: "Jamly",
            payload: { queuePosition: 42, referralCode: '<script>alert("x")</script>',
              verifyUrl: "https://getjamly.com/verify?token=demo&source=email",
              preRegisterUrl: "https://getjamly.com", inviteCode: "BETA-DEMO", reservedUsername: "producer" } });
          assert.ok(email.html.includes(`<html lang="${locale}">`));
          assert.ok(email.html.includes('role="presentation"'));
          assert.ok(email.html.includes('src="cid:jamly-email-wordmark"'));
          assert.ok(!email.html.includes('>JAMLY</a>'));
          assert.ok(email.html.includes("&lt;script&gt;"));
          assert.ok(!email.html.includes("<script>"));
          assert.ok(email.text.includes("42"));
          assert.ok(!email.text.includes("<!doctype"));
          if (template === "waitlist_verification") assert.ok(email.html.includes("token=demo&amp;source=email"));
          if (template === "waitlist_invite") assert.ok(email.text.includes("BETA-DEMO"));
          if (template === "waitlist_welcome") assert.ok(!email.html.includes("<pre>"));
        }
      }
    }
  },

  {
    name: "Jamly contact routes build encoded mailto links",
    run() {
      assert.equal(JAMLY_EMAILS.noreply, "noreply@getjamly.com");
      assert.equal(
        createMailto(JAMLY_EMAILS.payment, { subject: "Order #42" }),
        "mailto:payment@getjamly.com?subject=Order+%2342"
      );
    }
  },
  {
    name: "Jamly brand metadata uses wordmark UI and v13 favicon assets",
    run() {
      const layout = appLayoutSource();
      const logo = jamlyLogoSource();
      const manifest = readFileSync(resolve(process.cwd(), "public/site.webmanifest"), "utf8");
      const envExample = readFileSync(resolve(process.cwd(), ".env.example"), "utf8");
      const runbook = readFileSync(resolve(process.cwd(), "NEW_VDS_SETUP_WINDOWS.md"), "utf8");

      assert.ok(logo.includes("JAMLY"));
      assert.ok(logo.includes("bg-gradient-to-r"));
      assert.ok(!/export function JamlyWordmark[\s\S]+<JamlyLogoMark/.test(logo));
      assert.ok(layout.includes("GOOGLE_SITE_VERIFICATION"));
      assert.ok(envExample.includes("GOOGLE_SITE_VERIFICATION="));
      assert.ok(runbook.includes("GOOGLE_SITE_VERIFICATION="));
      assert.ok(layout.includes("/favicon-v13.svg?v=20260829-1"));
      assert.ok(layout.includes("/favicon-v13.ico?v=20260829-1"));
      assert.ok(layout.includes("/apple-touch-icon-v13.png?v=20260829-1"));
      assert.ok(manifest.includes("/icon-192-v13.png?v=20260829-1"));
      assert.ok(manifest.includes("/icon-512-v13.png?v=20260829-1"));
    }
  },
  {
    name: "Google discovery files expose only public Jamly routes",
    run() {
      const robots = robotsSource();
      const sitemap = sitemapSource();
      const middleware = supabaseMiddlewareSource();

      assert.ok(robots.includes("https://getjamly.com/sitemap.xml"));
      assert.ok(robots.includes('"/admin"'));
      assert.ok(robots.includes('"/api"'));
      assert.ok(sitemap.includes("https://getjamly.com"));
      assert.ok(sitemap.includes('"/discover"'));
      assert.ok(!sitemap.includes('"/admin"'));
      assert.ok(middleware.includes('path === "/robots.txt"'));
      assert.ok(middleware.includes('path === "/sitemap.xml"'));
      assert.ok(
        /function isMainPublicPath[\s\S]+path === "\/robots\.txt"[\s\S]+path === "\/sitemap\.xml"/.test(
          middleware
        )
      );
    }
  },
  {
    name: "marketplace config keeps labels in sync with categories",
    run() {
      assert.deepEqual(
        [...listingCategories].sort(),
        Object.keys(categoryLabels.tr).sort()
      );
      assert.deepEqual(
        Object.keys(categoryLabels.tr).sort(),
        Object.keys(categoryLabels.en).sort()
      );
      assert.deepEqual(
        Object.keys(deliverySpeedLabels.tr).sort(),
        Object.keys(deliverySpeedLabels.en).sort()
      );
      assert.ok(jamMatchCategorySignals["guitar-riff"].categories.includes("Guitar"));
    }
  },
  {
    name: "Jam Match keeps guitar custom work discoverable",
    run() {
      const results = findJamMatches(
        {
          prompt: "need a guitar riff for a pop r&b single",
          categoryIds: ["guitar-riff"],
          genreId: "r-and-b",
          budget: { min: 0, max: 500 },
          deadlineId: "flexible",
          workType: "custom",
          language: "en"
        },
        listings,
        creators
      );

      assert.ok(
        results.some((result) => result.listingId === "neon-session-guitar"),
        "expected Neon Session Guitar to remain a valid Jam Match result"
      );
    }
  },
  {
    name: "Jam Match keeps trap beat ready-made discovery intact",
    run() {
      const results = findJamMatches(
        {
          prompt: "dark trap beat around 140 bpm",
          categoryIds: ["beat"],
          genreId: "trap",
          budget: { min: 0, max: 200 },
          deadlineId: "3-days",
          workType: "ready",
          language: "en"
        },
        listings,
        creators
      );

      assert.ok(
        results.some((result) => result.listingId === "night-shift-bounce"),
        "expected Night Shift Bounce to remain a valid Jam Match result"
      );
    }
  },
  {
    name: "reserved founder headline remains protected",
    run() {
      assert.equal(isReservedFounderHeadline(JAMLY_FOUNDER_HEADLINE), true);
      assert.equal(isJamlyFounderAccount("koraykurt.vrdn@gmail.com"), true);
      assert.equal(canUseProfileHeadline(JAMLY_FOUNDER_HEADLINE, "buyer@example.com"), false);
      assert.equal(canUseProfileHeadline(JAMLY_FOUNDER_HEADLINE, "koraykurt.vrdn@gmail.com"), true);
    }
  },
  {
    name: "social links reject active URL schemes",
    run() {
      assert.equal(sanitizeExternalUrl("javascript:alert(1)"), "");
      assert.equal(sanitizeExternalUrl("data:text/html,<script>alert(1)</script>"), "");
      assert.equal(sanitizeExternalUrl("https://example.com/path"), "https://example.com/path");

      const links = socialLinksFromRecord({
        website: "javascript:alert(1)",
        instagram: "https://instagram.com/jamly"
      });

      assert.equal(links.length, 1);
      assert.equal(links[0]?.platform, "instagram");
    }
  },

  // --- Waitlist -----------------------------------------------------------
  {
    name: "waitlist rejects malformed emails and missing consent",
    run() {
      const base = {
        email: "producer@example.com",
        persona: "creator" as const,
        interests: [],
        locale: "tr" as const,
        acceptedTerms: true,
        marketingOptIn: false
      };

      assert.equal(validateWaitlistSubmission(base).length, 0);

      const noConsent = validateWaitlistSubmission({ ...base, acceptedTerms: false });
      assert.ok(noConsent.some((error) => error.code === "terms_required"));

      for (const email of ["", "no-at-sign", "two@@at.com", "trailing@dot."]) {
        const errors = validateWaitlistSubmission({ ...base, email });
        assert.ok(
          errors.some((error) => error.code === "invalid_email"),
          `expected ${email} to be rejected`
        );
      }
    }
  },
  {
    name: "waitlist normalizes email and username so duplicates collide",
    run() {
      assert.equal(normalizeEmail("  Producer@Example.COM "), "producer@example.com");
      assert.equal(normalizeUsername("  @Jamly-Producer "), "jamly-producer");

      // Reserved usernames must fail the shape check before reaching the database.
      const errors = validateWaitlistSubmission({
        email: "a@b.co",
        reservedUsername: "Bad Username!",
        persona: "both",
        interests: [],
        locale: "en",
        acceptedTerms: true,
        marketingOptIn: false
      });
      assert.ok(errors.some((error) => error.code === "invalid_username"));
    }
  },
  {
    name: "referral codes are normalized or discarded, never trusted raw",
    run() {
      assert.equal(normalizeReferralCode("abc123def0"), "ABC123DEF0");
      assert.equal(normalizeReferralCode(" ab-c1 23de "), "ABC123DE");
      assert.equal(normalizeReferralCode("ab"), undefined);
      assert.equal(normalizeReferralCode(null), undefined);

      // The safety property is that whatever survives is alphanumeric only, so
      // it can never carry SQL or filter syntax into a lookup. A hostile string
      // may still be shaped like a code — it simply will not match one.
      const hostile = normalizeReferralCode("'; drop table users; --");
      assert.ok(hostile === undefined || /^[A-Z0-9]{6,16}$/.test(hostile));
      assert.ok(!(hostile ?? "").includes(";"));
      assert.ok(!(hostile ?? "").includes(" "));
    }
  },
  {
    name: "founding tier boundaries match the badge rules",
    run() {
      assert.equal(foundingTierFor(1), "first_100");
      assert.equal(foundingTierFor(100), "first_100");
      assert.equal(foundingTierFor(101), "first_1000");
      assert.equal(foundingTierFor(1000), "first_1000");
      assert.equal(foundingTierFor(1001), "community");
    }
  },
  {
    name: "profile readiness separates launch-ready creators from incomplete accounts",
    run() {
      const readyCreator = profileReadiness({
        role: "creator",
        handle: "neon-producer",
        fullName: "Neon Producer",
        headline: "Custom hooks and beat production",
        bio: "A focused creator profile with enough context for buyers to understand sound, process, scope, and delivery expectations.",
        avatarUrl: "https://example.com/avatar.png",
        coverUrl: "https://example.com/cover.png",
        specialties: ["Trap", "R&B", "Mixing"],
        socialLinkCount: 2,
        activeListingCount: 1
      });
      const incompleteCreator = profileReadiness({
        role: "creator",
        handle: "x",
        fullName: "",
        headline: "",
        bio: "",
        avatarUrl: "",
        coverUrl: "",
        specialties: [],
        socialLinkCount: 0,
        activeListingCount: 0
      });

      assert.equal(readyCreator.level, "launch_ready");
      assert.equal(readyCreator.score, 100);
      assert.ok(incompleteCreator.score < 30);
      assert.ok(incompleteCreator.missing.includes("creator_listing"));
    }
  },
  {
    name: "ops run health escalates stale or failed retention signals",
    run() {
      const now = Date.parse("2026-08-28T12:00:00Z");
      const healthy = opsRunHealth({
        checkedAtMs: now,
        retentionRuns: [{ mode: "dry_run", status: "completed", created_at: "2026-08-28T10:00:00Z" }],
        storageAudit: { checkedAt: "2026-08-28T11:00:00Z" }
      });
      const failed = opsRunHealth({
        checkedAtMs: now,
        retentionRuns: [{ mode: "execute", status: "failed", created_at: "2026-08-28T11:00:00Z", error_message: "boom" }],
        storageAudit: { checkedAt: "2026-08-28T11:00:00Z" }
      });
      const stale = opsRunHealth({
        checkedAtMs: now,
        retentionRuns: [{ mode: "dry_run", status: "completed", created_at: "2026-08-26T00:00:00Z" }],
        storageAudit: { checkedAt: "2026-08-26T00:00:00Z" }
      });

      assert.equal(healthy.status, "ok");
      assert.equal(failed.status, "critical");
      assert.equal(failed.retention.message, "boom");
      assert.equal(stale.status, "warning");
      assert.equal(stale.retention.status, "warning");
    }
  },
  {
    name: "admin and pre-register UI sources do not contain UTF-8 mojibake",
    run() {
      const files = [
        resolve(process.cwd(), "src", "app", "layout.tsx"),
        resolve(process.cwd(), "src", "components", "early-access-page.tsx"),
        ...uiSourceFiles(resolve(process.cwd(), "src", "components", "admin")),
        ...uiSourceFiles(resolve(process.cwd(), "src", "app", "admin")),
        ...uiSourceFiles(resolve(process.cwd(), "src", "app", "early-access"))
      ];

      for (const file of files) {
        const source = readFileSync(file, "utf8");
        assert.equal(
          /Ã|Ä|Å|�/.test(source),
          false,
          `${file} contains likely mojibake`
        );
      }
    }
  },
  {
    name: "pre-register page keeps launch widgets removed",
    run() {
      const source = earlyAccessPageSource();

      assert.ok(source.includes("<EarlyAccessForm"));
      assert.ok(source.includes('id="early-access-form"'));
      assert.equal(source.includes("Launch Pass"), false);
      assert.equal(source.includes("Beat Streak"), false);
      assert.equal(source.includes("Launch Challenge"), false);
      assert.equal(source.includes("<LaunchPass"), false);
      assert.equal(source.includes("<LaunchBeatGame"), false);
      assert.equal(source.includes("<LaunchChallenge"), false);
    }
  },
  {
    name: "waitlist referral links stay on the pre-register root",
    run() {
      assert.equal(
        buildReferralUrl("https://pre-register.getjamly.com", "ABC123"),
        "https://pre-register.getjamly.com/?ref=ABC123"
      );
    }
  },
  {
    name: "waitlist launch signal is sanitized before persistence",
    run() {
      assert.deepEqual(
        sanitizeLaunchSignal({
          priority: "A",
          role: "both",
          need: "collab",
          readiness: "ready",
          beatScore: 240.8,
          beatRounds: 4,
          beatAccuracy: 91.2,
          beatBestStreak: 5,
          challengeTier: "alpha",
          completedChallenges: ["profile", "drop", "referral", "unknown"],
          launchReadinessScore: 96,
          extra: "discard"
        }),
        {
          priority: "A",
          role: "both",
          need: "collab",
          readiness: "ready",
          challengeTier: "alpha",
          beatScore: 240,
          beatRounds: 4,
          beatAccuracy: 91,
          beatBestStreak: 5,
          completedChallenges: ["profile", "drop", "referral"],
          launchReadinessScore: 96
        }
      );
      assert.deepEqual(sanitizeLaunchSignal({ priority: "Z", beatScore: 999999 }), {});
    }
  },
  // --- Money --------------------------------------------------------------
  {
    name: "money converts to minor units without float drift",
    run() {
      assert.equal(toMinorUnits(24.99), 2499);
      assert.equal(toMinorUnits(0.1), 10);
      assert.equal(toMinorUnits(0.29), 29);
      assert.equal(toMinorUnits(1.005), 101);
      assert.equal(toMinorUnits(0), 0);
      assert.equal(fromMinorUnits(2499), 24.99);
      assert.throws(() => toMinorUnits(-1));
      assert.throws(() => toMinorUnits(Number.NaN));
    }
  },
  {
    name: "revenue splits always reconcile to the total",
    run() {
      // 100 / 3 cannot divide evenly; naive rounding loses or invents a cent.
      const thirds = allocateByPercentage(10_000, [
        { id: "a", percent: 33.33 },
        { id: "b", percent: 33.33 },
        { id: "c", percent: 33.34 }
      ]);
      assert.equal(
        thirds.reduce((sum, entry) => sum + entry.amountMinor, 0),
        10_000
      );

      const awkward = allocateByPercentage(1, [
        { id: "a", percent: 50 },
        { id: "b", percent: 50 }
      ]);
      assert.equal(awkward.reduce((sum, entry) => sum + entry.amountMinor, 0), 1);

      const single = allocateByPercentage(2499, [{ id: "solo", percent: 100 }]);
      assert.equal(single[0].amountMinor, 2499);

      assert.deepEqual(allocateByPercentage(500, []), []);
    }
  },
  {
    name: "platform fee honours the configured minimum",
    run() {
      assert.equal(calculatePlatformFee(10_000), 1000);
      // A tiny sale still pays the floor rather than rounding to zero.
      assert.equal(calculatePlatformFee(100), 100);
      assert.equal(calculatePlatformFee(2499), 250);
    }
  },
  {
    name: "sandbox cards only accept explicit Jamly test numbers",
    run() {
      assert.equal(formatSandboxCardInput("4242424242424242"), "4242 4242 4242 4242");
      assert.equal(formatSandboxExpiryInput("1234"), "12/34");

      const approved = validateSandboxPaymentMethod({
        type: "card",
        card: {
          number: "4242 4242 4242 4242",
          expiry: "12/34",
          cvc: "123",
          name: "Jamly Sandbox"
        }
      });
      assert.equal(approved.ok, true);
      if (approved.ok) {
        assert.equal(approved.card.brand, "visa");
        assert.equal(approved.card.last4, "4242");
        assert.equal(approved.card.holder, "JAMLY SANDBOX");
      }

      assert.deepEqual(
        validateSandboxPaymentMethod({
          type: "card",
          card: {
            number: "4000 0000 0000 0002",
            expiry: "12/34",
            cvc: "123",
            name: "Decline Case"
          }
        }),
        { ok: false, error: "declined_card" }
      );
      assert.deepEqual(
        validateSandboxPaymentMethod({
          type: "card",
          card: {
            number: "4111 1111 1111 1111",
            expiry: "12/34",
            cvc: "123",
            name: "Not Whitelisted"
          }
        }),
        { ok: false, error: "unsupported_test_card" }
      );
    }
  },
  {
    name: "sandbox payment endpoint requires validated card payload",
    run() {
      const source = sandboxPaymentRouteSource();
      assert.ok(source.includes("validateSandboxPaymentMethod(body.paymentMethod)"));
      assert.ok(source.includes("status: 422"));
      assert.ok(source.includes("payment_method"));
      assert.ok(
        !source.includes("stripe"),
        "sandbox completion route must not accidentally charge a live provider"
      );
    }
  },

  // --- Order state machine ------------------------------------------------
  {
    name: "buyers can only cancel, never deliver their own order",
    run() {
      // This was a real vulnerability: the buyer could set `delivered`, which
      // minted revenue splits for a project they did not own.
      assert.deepEqual(allowedOrderTransitions("requested", "buyer"), ["cancelled"]);
      assert.deepEqual(allowedOrderTransitions("in_review", "buyer"), ["cancelled"]);
      assert.ok(!allowedOrderTransitions("in_review", "buyer").includes("delivered"));
      assert.ok(allowedOrderTransitions("in_review", "creator").includes("delivered"));
    }
  },
  {
    name: "terminal orders cannot be reopened by either party",
    run() {
      for (const role of ["creator", "buyer"] as const) {
        assert.deepEqual(allowedOrderTransitions("delivered", role), []);
        assert.deepEqual(allowedOrderTransitions("cancelled", role), []);
      }
      assert.ok(isTerminalOrderStatus("delivered"));
      assert.ok(!isTerminalOrderStatus("requested"));
    }
  },
  {
    name: "delivery entitlement requires settled payment",
    run() {
      assert.ok(grantsDeliveryEntitlement("paid", "delivered"));
      assert.ok(grantsDeliveryEntitlement("paid", "requested"));
      // Unpaid orders previously granted downloads immediately.
      assert.ok(!grantsDeliveryEntitlement("unpaid", "delivered"));
      assert.ok(!grantsDeliveryEntitlement("processing", "in_review"));
      assert.ok(!grantsDeliveryEntitlement("refunded", "delivered"));
      assert.ok(!grantsDeliveryEntitlement("paid", "cancelled"));
    }
  },

  // --- Reports ------------------------------------------------------------
  {
    name: "report validation enforces a usable description",
    run() {
      const base = {
        targetType: "listing" as const,
        targetId: "abc",
        category: "copyright" as const,
        description: "This beat uses my melody without permission."
      };
      assert.deepEqual(validateReport(base), []);
      assert.ok(validateReport({ ...base, description: "short" }).includes("description_too_short"));
      assert.ok(
        validateReport({ ...base, description: "x".repeat(2001) }).includes("description_too_long")
      );
    }
  },
  {
    name: "harmful report categories escalate on arrival",
    run() {
      assert.equal(defaultPriorityFor("harassment"), "urgent");
      assert.equal(defaultPriorityFor("fraud"), "urgent");
      assert.equal(defaultPriorityFor("copyright"), "high");
      assert.equal(defaultPriorityFor("spam"), "normal");
    }
  },

  // --- Badges -------------------------------------------------------------
  {
    name: "verification badges sort ahead of achievements",
    run() {
      const badge = (key: string, category: ProfileBadge["category"], order: number) =>
        ({
          key,
          nameTr: key,
          nameEn: key,
          descriptionTr: "",
          descriptionEn: "",
          category,
          rarity: "common",
          icon: "award",
          tone: "brand",
          awardedAt: "2026-01-01",
          displayOrder: order
        }) satisfies ProfileBadge;

      const sorted = sortBadgesForProfile([
        badge("first_sale", "marketplace", 1),
        badge("community", "community", 1),
        badge("verified", "verification", 99),
        badge("founding", "early_access", 1)
      ]);

      assert.deepEqual(
        sorted.map((item) => item.key),
        ["verified", "founding", "first_sale", "community"]
      );
    }
  },

  // --- Admin authorization ------------------------------------------------
  {
    name: "admin search strips PostgREST filter metacharacters",
    run() {
      // Commas and parens would break out of an .or() filter expression.
      assert.equal(sanitizeSearch("jam,ly(evil)"), "jam ly evil");
      assert.equal(sanitizeSearch("  spaced   out  "), "spaced out");
      assert.equal(sanitizeSearch("user@example.com"), "user@example.com");
      assert.equal(sanitizeSearch(null), "");
      assert.equal(sanitizeSearch("x".repeat(200)).length, 80);
    }
  },
  {
    name: "admin id validation rejects non-uuid input",
    run() {
      assert.doesNotThrow(() => assertUuid("3f2504e0-4f89-41d3-9a0c-0305e82c3301"));
      for (const value of ["", "not-a-uuid", "3f2504e0-4f89-41d3-9a0c", "'; drop table --"]) {
        assert.throws(() => assertUuid(value), `expected ${value} to be rejected`);
      }
    }
  },
  {
    name: "admin roles cannot exceed their capability set",
    run() {
      // Menu hiding is not authorization, but the mirrored table must still
      // match the database so the console never offers a forbidden action.
      assert.ok(roleHas("super_admin", "admin.manage"));
      assert.ok(!roleHas("admin", "admin.manage"));
      assert.ok(!roleHas("moderator", "finance.manage"));
      assert.ok(!roleHas("support", "badge.manage"));
      assert.ok(!roleHas("analyst", "user.moderate"));
      assert.ok(roleHas("moderator", "report.resolve"));
      assert.ok(!roleHas(null, "user.view"));
    }
  },
  {
    name: "admin waitlist actions preserve the pre-register gate",
    run() {
      assert.deepEqual(allowedWaitlistTransitions("pending"), [
        "verified",
        "suppressed",
        "blocked"
      ]);
      assert.ok(canTransitionWaitlistStatus("verified", "invited"));
      assert.ok(canTransitionWaitlistStatus("blocked", "verified"));
      assert.ok(!canTransitionWaitlistStatus("converted", "verified"));
      assert.ok(!isAdminMutableWaitlistStatus("converted"));
      assert.ok(isAdminMutableWaitlistStatus("invited"));
    }
  },
  {
    name: "admin waitlist intent scoring prioritizes safe high-signal entries",
    run() {
      const highSignal = waitlistIntentScore({
        status: "verified",
        persona: "both",
        referral_count: 4,
        risk_flags: [],
        verified_at: "2026-08-28T00:00:00.000Z",
        launch_signal: {
          priority: "A",
          beatAccuracy: 90,
          beatBestStreak: 3,
          launchReadinessScore: 96
        }
      });
      const risky = waitlistIntentScore({
        status: "verified",
        persona: "both",
        referral_count: 4,
        risk_flags: ["disposable_email"],
        verified_at: "2026-08-28T00:00:00.000Z",
        launch_signal: {
          priority: "A",
          beatAccuracy: 90,
          beatBestStreak: 3,
          launchReadinessScore: 96
        }
      });
      const blocked = waitlistIntentScore({
        status: "blocked",
        persona: "creator",
        referral_count: 8,
        risk_flags: ["manual_review"],
        verified_at: null
      });

      assert.equal(waitlistIntentBucket(highSignal), "high");
      assert.ok(risky < highSignal);
      assert.equal(waitlistIntentBucket(blocked), "cold");
    }
  },
  {
    name: "beta allowlist handles normalize consistently",
    run() {
      const handles = betaAllowedHandleSet(" KorayKurt, hakanefe ,, JamlyBuyer ");
      assert.ok(handles.has("koraykurt"));
      assert.ok(handles.has("hakanefe"));
      assert.ok(handles.has("jamlybuyer"));
      assert.equal(handles.size, 3);
      assert.ok(isHandleBetaAllowed(" KORAYKURT "));
      assert.ok(!isHandleBetaAllowed("randomuser"));
    }
  },

  // --- Retention ----------------------------------------------------------
  {
    name: "retention cleanup never targets durable identity or money tables",
    run() {
      const sql = retentionMigrationSql().toLowerCase();
      const forbiddenDeleteTargets = [
        "profiles",
        "auth.users",
        "admin_accounts",
        "admin_audit_log",
        "order_requests",
        "payments",
        "ledger_entries",
        "revenue_splits",
        "reports"
      ];

      for (const table of forbiddenDeleteTargets) {
        const deletePattern = new RegExp(`delete\\s+from\\s+(?:public\\.)?${table.replace(".", "\\.")}\\b`);
        assert.ok(!deletePattern.test(sql), `retention must not delete from ${table}`);
        assert.ok(sql.includes(`'${table}'`), `retention summary must name ${table} as protected`);
      }
    }
  },
  {
    name: "retention cleanup only deletes approved ephemeral data",
    run() {
      const sql = retentionMigrationSql().toLowerCase();
      const allowedDeleteTargets = [
        "rate_limit_counters",
        "waitlist_events",
        "notifications",
        "messages",
        "conversations"
      ];
      const deleteTargets = [...sql.matchAll(/delete\s+from\s+(?:public\.)?([a-z_]+)/g)].map(
        (match) => match[1]
      );

      assert.ok(deleteTargets.length > 0, "retention migration should include execute-mode deletes");
      assert.deepEqual(
        [...new Set(deleteTargets)].sort(),
        allowedDeleteTargets.sort()
      );
      assert.ok(
        sql.includes("c.order_request_id is null"),
        "non-order conversation guard must stay in message/conversation pruning"
      );
    }
  },
  {
    name: "retention run log controls keep dry-run previews from bloating DB",
    run() {
      const sql = retentionRunLogControlsSql().toLowerCase();
      const api = adminRetentionApiSource();
      const runner = readFileSync(resolve(process.cwd(), "scripts/run-retention-cleanup.mjs"), "utf8");
      const pkg = readFileSync(resolve(process.cwd(), "package.json"), "utf8");

      assert.ok(sql.includes("p_record_run boolean default true"));
      assert.ok(sql.includes("'recorded', p_record_run"));
      assert.ok(sql.includes("mode = 'dry_run'"));
      assert.ok(sql.includes("status = 'completed'"));
      assert.ok(sql.includes("created_at < retention_run_cutoff"));
      assert.ok(sql.includes("'retention_dry_run_logs'"));
      assert.ok(sql.includes("'execute runs'"));
      assert.ok(sql.includes("'failed runs'"));
      assert.ok(api.includes("p_record_run: false"));
      assert.ok(api.includes("p_record_run: true"));
      assert.ok(runner.includes("--record-run"));
      assert.ok(runner.includes("execute || recordRun"));
      assert.ok(pkg.includes("retention:dry-run:recorded"));
    }
  },
  {
    name: "Supabase migration runner loads local env files",
    run() {
      const runner = applySupabaseMigrationSource();

      assert.ok(runner.includes('loadEnv(resolve(process.cwd(), ".env.local"))'));
      assert.ok(runner.includes('loadEnv(resolve(process.cwd(), ".env.production.local"))'));
      assert.ok(runner.includes("SUPABASE_DATABASE_URL || process.env.DATABASE_URL"));
      assert.ok(runner.includes("if (!process.env[key]) process.env[key] = value"));
    }
  },
  {
    name: "premium retention doubles user-facing ephemeral windows",
    run() {
      const sql = retentionMigrationSql();

      assert.ok(sql.includes("retention_multiplier >= 1"));
      assert.ok(sql.includes("retention_multiplier <= 4"));
      assert.ok(sql.includes("'premiumRetentionDays', read_notification_base_days * 2"));
      assert.ok(sql.includes("'premiumRetentionDays', unread_notification_base_days * 2"));
      assert.ok(sql.includes("'premiumRetentionDays', message_base_days * 2"));
      assert.ok(sql.includes("'premiumRetentionDays', 60"));
    }
  },
  {
    name: "admin retention plan changes are guarded and audited",
    run() {
      const sql = retentionPlanActionSql();

      assert.ok(sql.includes("public.admin_has('admin.manage')"));
      assert.ok(sql.includes("p_plan not in ('standard', 'premium')"));
      assert.ok(sql.includes("A reason is required to change retention plans"));
      assert.ok(sql.includes("when p_plan = 'premium' then 2 else 1"));
      assert.ok(sql.includes("'retention.plan_change'"));
      assert.ok(sql.includes("perform public.record_admin_action"));
      assert.ok(sql.includes("grant execute on function public.admin_set_retention_plan"));
    }
  },
  {
    name: "admin beta access changes are explicit, guarded, and audited",
    run() {
      const sql = betaAccessSql();

      assert.ok(sql.includes("create table if not exists public.profile_beta_access"));
      assert.ok(sql.includes("profile_id = auth.uid()"));
      assert.ok(sql.includes("public.admin_has('admin.manage')"));
      assert.ok(sql.includes("A reason is required to change beta access"));
      assert.ok(sql.includes("'beta.access_change'"));
      assert.ok(sql.includes("perform public.record_admin_action"));
      assert.ok(sql.includes("grant execute on function public.admin_set_beta_access"));
      assert.ok(!/waitlist_entries[\s\S]+references public\.profile_beta_access/i.test(sql));
    }
  },
  {
    name: "waitlist launch signals are stored as bounded metadata only",
    run() {
      const sql = waitlistLaunchSignalSql();

      assert.ok(sql.includes("add column if not exists launch_signal jsonb"));
      assert.ok(sql.includes("jsonb_typeof(launch_signal) = 'object'"));
      assert.ok(sql.includes("p_launch_signal jsonb default '{}'::jsonb"));
      assert.ok(sql.includes("clean_launch_signal"));
      assert.ok(sql.includes("'launch_signal', clean_launch_signal"));
      assert.ok(!/grant\s+select\s+on\s+public\.waitlist_entries\s+to\s+anon/i.test(sql));
    }
  },
  {
    name: "members can only read their own retention settings",
    run() {
      const sql = retentionSelfReadSql();

      assert.ok(sql.includes("for select"));
      assert.ok(sql.includes("profile_id = auth.uid()"));
      assert.ok(sql.includes("public.admin_has('admin.manage')"));
      assert.ok(!/for\s+(insert|update|delete|all)/i.test(sql));
    }
  },
  {
    name: "account status uses server-side beta access truth",
    run() {
      const api = accountStatusApiSource();
      const hook = currentAccountHookSource();

      assert.ok(api.includes("process.env.JAMLY_BETA_ALLOWED_HANDLES"));
      assert.ok(api.includes("resolveBetaAccess"));
      assert.ok(api.includes("isBetaDirectAllowed"));
      assert.ok(api.includes("isBetaHandleAllowed"));
      assert.ok(hook.includes("/api/account/status"));
      assert.ok(!hook.includes("NEXT_PUBLIC_BETA_ALLOWED_HANDLES"));
    }
  },
  {
    name: "password recovery accepts Supabase code and hash-token callbacks",
    run() {
      const form = passwordFormsSource();
      const client = supabaseClientSource();

      assert.ok(client.includes('flowType: "implicit"'));
      assert.ok(client.includes("detectSessionInUrl: true"));
      assert.ok(form.includes("exchangeCodeForSession("));
      assert.ok(form.includes("params.flowId ? { flowId: params.flowId } : undefined"));
      assert.ok(form.includes("client.auth.verifyOtp"));
      assert.ok(form.includes('token_hash: params.tokenHash'));
      assert.ok(form.includes('type: "recovery"'));
      assert.ok(form.includes("client.auth.setSession"));
      assert.ok(form.includes('hash.get("access_token")'));
      assert.ok(form.includes('search.get("code")'));
      assert.ok(form.includes('search.get("token_hash")'));
      assert.ok(form.includes('search.get("sb_flow_id")'));
      assert.ok(form.includes("clearPasswordRecoveryParams"));
      assert.ok(form.includes("window.clearTimeout(timer)"));
    }
  },
  {
    name: "beta gate returns API errors instead of cross-origin redirects",
    run() {
      const source = supabaseMiddlewareSource();
      const smoke = smokeBetaGateSource();

      assert.ok(source.includes('path.startsWith("/api/")'));
      assert.ok(source.includes("beta_access_required"));
      assert.ok(source.includes("status: 403"));
      assert.ok(
        /const allowed = await isBetaAllowed\(context\);[\s\S]+path\.startsWith\("\/api\/"\)[\s\S]+beta_access_required[\s\S]+return redirectToPreRegister/.test(
          source
        )
      );
      assert.ok(smoke.includes("status of (401|403)"));
    }
  },
  {
    name: "admin users API and panel expose profile readiness",
    run() {
      const route = readFileSync(resolve(process.cwd(), "src/app/api/admin/users/route.ts"), "utf8");
      const panel = readFileSync(resolve(process.cwd(), "src/components/admin-dashboard.tsx"), "utf8");

      assert.ok(route.includes("profileReadiness"));
      assert.ok(route.includes("activeListingCount"));
      assert.ok(route.includes("socialLinksFromRecord"));
      assert.ok(route.includes("readiness:"));
      assert.ok(panel.includes("ReadinessBadge"));
      assert.ok(panel.includes("text.readiness"));
      assert.ok(panel.includes("user.readiness.score"));
    }
  },
  {
    name: "account profile readiness uses real active listing count",
    run() {
      const page = accountProfilePageSource();
      const data = readFileSync(resolve(process.cwd(), "src/lib/supabase-data.ts"), "utf8");

      assert.ok(data.includes("fetchActiveCreatorListingCount"));
      assert.ok(data.includes('.eq("is_active", true)'));
      assert.ok(page.includes("fetchActiveCreatorListingCount(client, user.id)"));
      assert.ok(page.includes("activeListingCount"));
      assert.ok(!page.includes("creator.completedOrders > 0"));
    }
  },
  {
    name: "admin waitlist invite action queues a transactional email",
    run() {
      const route = adminWaitlistStatusRouteSource();
      const mailer = mailerSource();

      assert.ok(route.includes("queueWaitlistInviteEmail"));
      assert.ok(route.includes('status === "invited"'));
      assert.ok(route.includes('entry.status !== "invited"'));
      assert.ok(route.includes("ensureLaunchInvite"));
      assert.ok(route.includes("BETA-"));
      assert.ok(route.includes("launch_invites"));
      assert.ok(route.includes("inviteEmail"));
      assert.ok(mailer.includes("queueWaitlistInviteEmail"));
      assert.ok(mailer.includes('template: "waitlist_invite"'));
      assert.ok(mailer.includes("inviteCode"));
      assert.ok(mailer.includes("Beta invite code"));
      assert.ok(mailer.includes("This email alone does not grant sign-in access"));
      assert.ok(mailer.includes("Ürün erişimi ayrı admin onayı ile açılır"));
    }
  },
  {
    name: "admin waitlist list surfaces active launch invite codes",
    run() {
      const route = adminWaitlistRouteSource();
      const panel = adminWaitlistPanelSource();

      assert.ok(route.includes("getLaunchInviteSummaries"));
      assert.ok(route.includes("launch_invite"));
      assert.ok(route.includes("launch_invites"));
      assert.ok(route.includes(".is(\"redeemed_at\", null)"));
      assert.ok(panel.includes("LaunchInvitePill"));
      assert.ok(panel.includes("Beta code"));
      assert.ok(panel.includes("entry.launch_invite.inviteCode"));
    }
  },
  {
    name: "admin waitlist conversion links existing accounts without creating auth users",
    run() {
      const route = adminWaitlistConvertRouteSource();
      const panel = adminWaitlistPanelSource();

      assert.ok(route.includes("matching_account_not_found"));
      assert.ok(route.includes("client.auth.admin.listUsers"));
      assert.ok(!route.includes("auth.admin.createUser"));
      assert.ok(route.includes("admin_set_beta_access"));
      assert.ok(route.includes('status: "converted"'));
      assert.ok(route.includes("converted_profile_id"));
      assert.ok(route.includes("redeemed_at"));
      assert.ok(route.includes("waitlist.converted"));
      assert.ok(panel.includes("/convert"));
      assert.ok(panel.includes("Convert to account"));
    }
  },
  {
    name: "admin retention panel surfaces storage cost audit reports",
    run() {
      const api = adminRetentionApiSource();
      const panel = adminRetentionPanelSource();

      assert.ok(api.includes("opsRunHealth"));
      assert.ok(api.includes("health"));
      assert.ok(api.includes("work\", \"storage-retention-runs\""));
      assert.ok(api.includes("readLatestStorageAudit"));
      assert.ok(api.includes("deletionCandidateBytes"));
      assert.ok(api.includes("storageAudit"));
      assert.ok(panel.includes("OpsHealthBand"));
      assert.ok(panel.includes("Operational health"));
      assert.ok(panel.includes("Storage cost signal"));
      assert.ok(panel.includes("storageAudit.deletionCandidateBytes"));
      assert.ok(panel.includes("formatBytes"));
      assert.ok(panel.includes("npm run storage:audit"));
    }
  },

  // --- VDS artifact retention --------------------------------------------
  {
    name: "smoke artifact pruning removes expired files first",
    run() {
      const day = 24 * 60 * 60 * 1000;
      const nowMs = Date.UTC(2026, 7, 28);
      const plan = planArtifactPrune(
        [
          { path: "fresh.png", sizeBytes: 10, modifiedAtMs: nowMs - day },
          { path: "old.png", sizeBytes: 10, modifiedAtMs: nowMs - 10 * day }
        ],
        { nowMs, keepDays: 7, maxBytes: 100 }
      );

      assert.deepEqual(plan.keepFiles.map((file) => file.path), ["fresh.png"]);
      assert.deepEqual(plan.deleteFiles.map((file) => file.path), ["old.png"]);
    }
  },
  {
    name: "smoke artifact pruning respects the total size budget",
    run() {
      const nowMs = Date.UTC(2026, 7, 28);
      const plan = planArtifactPrune(
        [
          { path: "newest.png", sizeBytes: 60, modifiedAtMs: nowMs },
          { path: "middle.png", sizeBytes: 60, modifiedAtMs: nowMs - 1 },
          { path: "oldest.png", sizeBytes: 20, modifiedAtMs: nowMs - 2 }
        ],
        { nowMs, keepDays: 7, maxBytes: 100 }
      );

      assert.deepEqual(plan.keepFiles.map((file) => file.path), ["newest.png", "oldest.png"]);
      assert.deepEqual(plan.deleteFiles.map((file) => file.path), ["middle.png"]);
      assert.equal(plan.keptBytes, 80);
      assert.equal(plan.deletedBytes, 60);
    }
  },
  {
    name: "storage retention audit protects referenced media and flags old orphans",
    run() {
      const now = Date.parse("2026-08-28T00:00:00Z");
      const recent = now - 6 * 60 * 60 * 1000;
      const old = now - 4 * 24 * 60 * 60 * 1000;
      const plan = planStorageRetentionAudit(
        [
          {
            bucket: "profile-media",
            name: "user/avatar.png",
            sizeBytes: 10,
            createdAtMs: old,
            updatedAtMs: old
          },
          {
            bucket: "audio-previews",
            name: "user/orphan.mp3",
            sizeBytes: 20,
            createdAtMs: old,
            updatedAtMs: old
          },
          {
            bucket: "collab-files",
            name: "project/recent.wav",
            sizeBytes: 30,
            createdAtMs: recent,
            updatedAtMs: recent
          },
          {
            bucket: "unknown",
            name: "leave-alone.bin",
            sizeBytes: 40,
            createdAtMs: old,
            updatedAtMs: old
          }
        ],
        [{ bucket: "profile-media", name: "user/avatar.png", reason: "profile avatar" }],
        { nowMs: now, orphanGraceDays: 2 }
      );

      assert.equal(plan.inspectedObjects, 3);
      assert.equal(plan.ignoredObjects, 1);
      assert.equal(plan.protectedObjects, 1);
      assert.equal(plan.orphanObjects, 2);
      assert.equal(plan.deletionCandidates, 1);
      assert.deepEqual(plan.deletionCandidateObjects, [
        {
          bucket: "audio-previews",
          name: "user/orphan.mp3",
          sizeBytes: 20
        }
      ]);
      assert.deepEqual(plan.sampleCandidates[0], {
        bucket: "audio-previews",
        name: "user/orphan.mp3",
        sizeBytes: 20
      });
    }
  },
  {
    name: "storage retention audit extracts Supabase public URLs and private paths",
    run() {
      assert.deepEqual(
        extractStorageReference(
          "https://x.supabase.co/storage/v1/object/public/listing-covers/user%201/cover.png"
        ),
        {
          bucket: "listing-covers",
          name: "user 1/cover.png",
          reason: "public URL reference"
        }
      );
      assert.deepEqual(
        extractStorageReference("creator/listing/mp3/file.zip", "license-deliverables"),
        {
          bucket: "license-deliverables",
          name: "creator/listing/mp3/file.zip",
          reason: "database path reference"
        }
      );
      assert.equal(extractStorageReference("https://example.com/image.png"), null);
    }
  }
];

// Run every test even when one fails: a fail-fast loop hides how much else is
// broken, which is exactly what you need to know during a release check.
const failures: { name: string; error: unknown }[] = [];

for (const test of tests) {
  try {
    test.run();
    process.stdout.write(`PASS ${test.name}\n`);
  } catch (error) {
    failures.push({ name: test.name, error });
    process.stdout.write(`FAIL ${test.name}\n`);
  }
}

if (failures.length > 0) {
  process.stdout.write(`\n${failures.length} of ${tests.length} tests failed:\n`);
  for (const failure of failures) {
    const message = failure.error instanceof Error ? failure.error.message : String(failure.error);
    process.stdout.write(`\n  ${failure.name}\n    ${message.split("\n").join("\n    ")}\n`);
  }
  process.exitCode = 1;
} else {
  process.stdout.write(`\n${tests.length} tests passed.\n`);
}
