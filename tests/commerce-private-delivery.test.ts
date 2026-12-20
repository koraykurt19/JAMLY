import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import * as access from "../src/lib/server/commerce-access";
import * as services from "../src/lib/server/supabase-service";
import { GET as storagePolicy } from "../src/app/api/commerce/storage-policy/route";
import { GET as download } from "../src/app/api/commerce/orders/[id]/download/route";

afterEach(() => mock.restoreAll());
const id = "b80c5730-5532-4aa6-93a9-e4f056fe1c13";
const order = {
  id,
  buyer_id: "buyer",
  creator_id: "creator",
  listing_id: "listing",
  payment_status: "paid",
  status: "delivered",
  delivery_path_snapshot: "creator/listing/product/original.zip",
  license_tier: "non_exclusive",
  license_price: 25,
  currency: "USD"
};
const request = () => new Request("http://localhost/api/commerce/orders/test/download");
const context = { params: Promise.resolve({ id }) };

function setup(
  options: {
    order?: Partial<typeof order> | null;
    payments?: unknown[];
    rpcError?: { code: string };
    rpcPath?: string;
    signError?: boolean;
    actor?: string;
  } = {}
) {
  const signed: unknown[][] = [];
  const queried: unknown[][] = [];
  const row = options.order === null ? null : { ...order, ...options.order };
  const client = {
    from(table: string) {
      const chain = {
        select() {
          return chain;
        },
        eq(column: string, value: unknown) {
          queried.push([table, column, value]);
          return chain;
        },
        maybeSingle: async () => ({ data: row, error: null }),
        limit: async () => ({
          data: options.payments ?? [{ amount_minor: 2500, currency: "USD" }],
          error: null
        })
      };
      return chain;
    },
    rpc: async () => ({
      data: options.rpcPath ?? row?.delivery_path_snapshot,
      error: options.rpcError ?? null
    }),
    storage: {
      from(bucket: string) {
        assert.equal(bucket, "license-deliverables");
        return {
          createSignedUrl: async (...args: unknown[]) => {
            signed.push(args);
            return {
              data: { signedUrl: "https://storage.invalid/object/sign/private?token=test" },
              error: options.signError ? {} : null
            };
          }
        };
      }
    }
  };
  mock.method(
    access,
    "requireCommerceAccount",
    async () =>
      ({ client, user: { id: options.actor ?? "buyer" } }) as unknown as Awaited<
        ReturnType<typeof access.requireCommerceAccount>
      >
  );
  mock.method(access, "requirePrivateDeliveryBucket", async () => undefined);
  return { signed, queried };
}
test("private storage preflight refuses public, missing and unverifiable paid buckets", async () => {
  for (const result of [
    { data: { public: true }, error: null },
    { data: null, error: {} },
    { data: { public: false }, error: null }
  ]) {
    mock.method(
      services,
      "createServiceRoleClient",
      () =>
        ({
          storage: {
            getBucket: async (name: string) => {
              assert.equal(name, "license-deliverables");
              return result;
            }
          }
        }) as unknown as NonNullable<ReturnType<typeof services.createServiceRoleClient>>
    );
    if (result.data?.public === false) await access.requirePrivateDeliveryBucket();
    else
      await assert.rejects(
        () => access.requirePrivateDeliveryBucket(),
        /private_storage_unverified/
      );
    mock.restoreAll();
  }
  mock.method(services, "createServiceRoleClient", () => null);
  await assert.rejects(() => access.requirePrivateDeliveryBucket(), /private_storage_unverified/);
});
test("unauthenticated storage access is denied before looking up the bucket", async () => {
  mock.method(access, "requireCommerceAccount", async () => {
    throw new access.CommerceAccessError(401, "authentication_required");
  });
  let checked = false;
  mock.method(access, "requirePrivateDeliveryBucket", async () => {
    checked = true;
  });
  assert.equal((await storagePolicy(request())).status, 401);
  assert.equal(checked, false);
});
test("download is bound to the buyer, original snapshot and a 60-second private URL", async () => {
  const { signed, queried } = setup();
  const response = await download(request(), context);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(signed, [["creator/listing/product/original.zip", 60, { download: true }]]);
  assert.ok(
    queried.some((call) => call[0] === "order_requests" && call[1] === "id" && call[2] === id)
  );
  const body = await response.json();
  assert.equal(body.expiresIn, 60);
  assert.equal("path" in body, false);
});
test("the original creator retains private order-package access, while outsiders do not", async () => {
  setup({ actor: "creator" });
  assert.equal((await download(request(), context)).status, 200);
  mock.restoreAll();
  const foreign = setup({ actor: "outsider" });
  assert.equal((await download(request(), context)).status, 404);
  assert.equal(foreign.signed.length, 0);
});
test("cancelled, unpaid, service and nonexistent orders cannot be downloaded", async () => {
  for (const row of [
    null,
    { payment_status: "unpaid" },
    { status: "cancelled" },
    { license_tier: "service" }
  ]) {
    const { signed } = setup({ order: row });
    assert.ok([403, 404].includes((await download(request(), context)).status));
    assert.equal(signed.length, 0);
    mock.restoreAll();
  }
});
test("a mutable paid flag is insufficient without a matching settled payment", async () => {
  for (const payments of [
    [],
    [{ amount_minor: 1, currency: "USD" }],
    [{ amount_minor: 2500, currency: "TRY" }]
  ]) {
    const { signed } = setup({ payments });
    assert.equal((await download(request(), context)).status, 403);
    assert.equal(signed.length, 0);
    mock.restoreAll();
  }
});
test("missing commerce RPC may use only a settled order snapshot, never today's listing", async () => {
  const success = setup({ rpcError: { code: "PGRST202" } });
  assert.equal((await download(request(), context)).status, 200);
  assert.equal(success.signed.length, 1);
  mock.restoreAll();
  const missing = setup({ rpcError: { code: "PGRST202" }, order: { delivery_path_snapshot: "" } });
  assert.equal((await download(request(), context)).status, 409);
  assert.equal(missing.signed.length, 0);
});
test("authorization errors never trigger the compatibility fallback", async () => {
  const { signed } = setup({ rpcError: { code: "42501" } });
  assert.equal((await download(request(), context)).status, 403);
  assert.equal(signed.length, 0);
});
test("foreign, public, traversal and malformed delivery references cannot be signed", async () => {
  for (const rpcPath of [
    "foreign/listing/product/file.zip",
    "https://storage.invalid/object/public/file.zip",
    "creator/listing/../foreign.zip",
    "creator/listing/file\\other.zip"
  ]) {
    const { signed } = setup({ rpcPath });
    assert.equal((await download(request(), context)).status, 409);
    assert.equal(signed.length, 0);
    mock.restoreAll();
  }
});
test("signing denial returns no download URL", async () => {
  setup({ signError: true });
  const response = await download(request(), context);
  assert.equal(response.status, 403);
  assert.equal("url" in (await response.json()), false);
});
