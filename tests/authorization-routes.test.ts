import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, mock, test } from "node:test";
import * as admin from "../src/lib/server/admin";
import * as service from "../src/lib/server/supabase-service";
import * as limiter from "../src/lib/server/rate-limit";
import * as mailer from "../src/lib/server/mailer";
import { PATCH as moderateAccount } from "../src/app/api/admin/users/[id]/status/route";
import { GET as listUsers } from "../src/app/api/admin/users/route";
import { GET as listListings } from "../src/app/api/admin/listings/route";
import { GET as listOrders } from "../src/app/api/admin/orders/route";
import { GET as listSkills } from "../src/app/api/admin/config/skills/route";
import { GET as overview } from "../src/app/api/admin/overview/route";
import { GET as waitlistStats, POST as joinWaitlist } from "../src/app/api/waitlist/route";
import { POST as verifyWaitlist } from "../src/app/api/waitlist/verify/route";

// These exercise actual route handlers with boundary clients replaced. They
// never load environment files, open a DB connection, send mail or apply SQL.
afterEach(() => mock.restoreAll());

const userId = "b80c5730-5532-4aa6-93a9-e4f056fe1c13";
const context = () => ({ params: Promise.resolve({ id: userId }) });
const jsonRequest = (path: string, body: unknown, method = "POST") =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

function allowRateLimit() {
  mock.method(limiter, "consumeRateLimit", async () => ({
    allowed: true, remaining: 1, retryAfterSeconds: 0
  }));
}

function adminClient(rpc: (name: string, args: Record<string, unknown>) => Promise<unknown>) {
  const capabilities: string[] = [];
  mock.method(admin, "requireCapability", async (_request: Request, capability: string) => {
    capabilities.push(capability);
    return { client: { rpc }, user: { id: userId } } as unknown as Awaited<ReturnType<typeof admin.requireCapability>>;
  });
  return capabilities;
}

test("account moderation denies a missing capability before mutating", async () => {
  mock.method(admin, "requireCapability", async (_request: Request, capability: string) => {
    assert.equal(capability, "user.moderate");
    throw new admin.AdminApiError(403, "capability_required", "Denied");
  });
  const response = await moderateAccount(jsonRequest("/status", { status: "banned", reason: "Abuse" }, "PATCH"), context());
  assert.equal(response.status, 403);
});

test("account restriction rejects absent/short reasons before the RPC", async () => {
  let calls = 0;
  adminClient(async () => { calls += 1; return { error: null }; });
  for (const reason of [undefined, "", " x "]) {
    const response = await moderateAccount(jsonRequest("/status", { status: "suspended", reason }, "PATCH"), context());
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "invalid_reason");
  }
  assert.equal(calls, 0);
});

test("moderation selects audited overload with normalized explicit reason", async () => {
  const capabilities = adminClient(async (name, args) => {
    assert.equal(name, "admin_set_profile_status");
    assert.deepEqual(args, { p_profile_id: userId, p_status: "banned", p_reason: "Repeated abuse" });
    return { error: null };
  });
  const response = await moderateAccount(jsonRequest("/status", { status: "banned", reason: " Repeated abuse " }, "PATCH"), context());
  assert.equal(response.status, 200);
  assert.deepEqual(capabilities, ["user.moderate"]);
});

test("restoring an account still explicitly selects the audited signature", async () => {
  adminClient(async (_name, args) => {
    assert.equal(args.p_status, "active");
    assert.ok(Object.hasOwn(args, "p_reason"));
    assert.equal(args.p_reason, null);
    return { error: null };
  });
  assert.equal((await moderateAccount(jsonRequest("/status", { status: "active" }, "PATCH"), context())).status, 200);
});

test("admin read endpoints enforce their specific capability", async () => {
  let required = "";
  mock.method(admin, "requireCapability", async (_request: Request, capability: string) => {
    required = capability;
    throw new admin.AdminApiError(403, "capability_required", "Denied");
  });
  for (const [handler, capability] of [
    [listUsers, "user.view"], [listListings, "listing.moderate"],
    [listOrders, "order.manage"], [listSkills, "config.manage"], [overview, "user.view"]
  ] as const) {
    assert.equal((await handler(new Request("http://localhost/api/admin/test"))).status, 403);
    assert.equal(required, capability);
  }
});

const signup = { email: "new@example.com", persona: "both", interests: ["beats"], locale: "en", acceptedTerms: true };

test("waitlist submission requires a trusted client, with no anonymous fallback", async () => {
  allowRateLimit();
  mock.method(service, "createServiceRoleClient", () => null);
  mock.method(limiter, "createServiceClient", () => { throw new Error("Anonymous write attempted"); });
  const response = await joinWaitlist(jsonRequest("/api/waitlist", signup));
  assert.equal(response.status, 503);
});

test("waitlist issues proof server-side and sends the raw token only to the email producer", async () => {
  allowRateLimit();
  let storedHash = "";
  mock.method(service, "createServiceRoleClient", () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      assert.equal(name, "join_waitlist");
      storedHash = String(args.p_verification_token_hash);
      assert.match(storedHash, /^[a-f0-9]{64}$/);
      assert.notEqual(storedHash, "attacker-chosen-proof");
      return { data: [{ queue_position: 1, referral_code: "TEST", status: "pending", already_registered: false }], error: null };
    }
  }) as unknown as ReturnType<typeof service.createServiceRoleClient>);
  mock.method(mailer, "queueWaitlistVerificationEmail", async (input: Parameters<typeof mailer.queueWaitlistVerificationEmail>[0]) => {
    assert.equal(input.email, signup.email);
    assert.equal(createHash("sha256").update(input.token).digest("hex"), storedHash);
    return { queued: false as const, reason: "not_configured" as const };
  });
  const response = await joinWaitlist(jsonRequest("/api/waitlist", { ...signup, referralCode: 123, p_verification_token_hash: "attacker-chosen-proof" }));
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.ok(!JSON.stringify(body).includes(storedHash));
});

test("trusted waitlist entry point rejects nonobjects and false string consent", async () => {
  allowRateLimit();
  mock.method(service, "createServiceRoleClient", () => { throw new Error("Invalid input reached trusted client"); });
  for (const body of [null, [], "invalid"]) {
    assert.equal((await joinWaitlist(jsonRequest("/api/waitlist", body))).status, 400);
  }
  assert.equal((await joinWaitlist(jsonRequest("/api/waitlist", { ...signup, acceptedTerms: "false" }))).status, 422);
});

test("verification requires trusted client and hashes the emailed raw token", async () => {
  allowRateLimit();
  const token = "test-only-verification-token";
  mock.method(service, "createServiceRoleClient", () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      assert.equal(name, "verify_waitlist_entry");
      assert.deepEqual(args, { p_token_hash: createHash("sha256").update(token).digest("hex") });
      return { data: [{ queue_position: 1, referral_code: "TEST" }], error: null };
    }
  }) as unknown as ReturnType<typeof service.createServiceRoleClient>);
  assert.equal((await verifyWaitlist(jsonRequest("/api/waitlist/verify", { token }))).status, 200);
});

test("verification and enqueue fail closed without the server credential", async () => {
  allowRateLimit();
  mock.method(service, "createServiceRoleClient", () => null);
  mock.method(limiter, "createServiceClient", () => { throw new Error("Anonymous write attempted"); });
  assert.equal((await verifyWaitlist(jsonRequest("/verify", { token: "test-only-token-with-length" }))).status, 503);
  mock.method(console, "info", () => undefined); // Do not log rendered token payloads in tests.
  assert.deepEqual(await mailer.enqueueEmail({ template: "waitlist_invite", to: "test@example.com", locale: "en", subject: "Test", payload: {} }), { queued: false, reason: "not_configured" });
});

test("public aggregate stats retain the anonymous read path", async () => {
  allowRateLimit();
  mock.method(limiter, "createServiceClient", () => ({
    rpc: async (name: string) => {
      assert.equal(name, "get_waitlist_stats");
      return { data: [{ total_count: 4, verified_count: 2, creator_count: 1 }], error: null };
    }
  }) as unknown as ReturnType<typeof limiter.createServiceClient>);
  mock.method(service, "createServiceRoleClient", () => { throw new Error("Aggregate read requires no server credential"); });
  const response = await waitlistStats(new Request("http://localhost/api/waitlist"));
  assert.deepEqual(await response.json(), { configured: true, total: 4, verified: 2, creators: 1 });
});

for (const canManageRetention of [false, true]) {
  test(`admin users preserve retention visibility without inventing hidden plans (manager=${canManageRetention})`, async () => {
    const queriedTables: string[] = [];
    const rows: Record<string, unknown[]> = {
      profiles: [{ id: userId, role: "buyer", handle: "tester", full_name: "Test User", account_status: "active" }],
      admin_accounts: [], profile_beta_access: [], listings: [],
      profile_retention_settings: [{ profile_id: userId, plan: "premium", retention_multiplier: 2 }]
    };
    const client = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        assert.equal(name, "admin_has");
        assert.equal(args.p_capability, "admin.manage");
        return { data: canManageRetention, error: null };
      },
      from: (table: string) => {
        queriedTables.push(table);
        const query = {
          select: () => query, order: () => query, limit: () => query, eq: () => query,
          then: (resolve: (value: { data: unknown[]; error: null }) => unknown) =>
            Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve)
        };
        return query;
      }
    };
    mock.method(admin, "requireCapability", async (_request: Request, capability: string) => {
      assert.equal(capability, "user.view");
      return { client, user: { id: userId } } as unknown as Awaited<ReturnType<typeof admin.requireCapability>>;
    });
    const response = await listUsers(new Request("http://localhost/api/admin/users"));
    assert.equal(response.status, 200);
    const { users } = await response.json();
    assert.equal(users[0].retentionPlan, canManageRetention ? "premium" : null);
    assert.equal(users[0].retentionMultiplier, canManageRetention ? 2 : null);
    assert.equal(queriedTables.includes("profile_retention_settings"), canManageRetention);
  });
}
