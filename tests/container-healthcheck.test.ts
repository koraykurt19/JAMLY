import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// Keep native ESM import when this test is compiled by the CommonJS test build.
const importProbe = new Function("url", "return import(url)") as (url: string) => Promise<{
  checkLiveness: (url: string, timeoutMs?: number) => Promise<boolean>;
}>;
const probe = importProbe(
  pathToFileURL(join(process.cwd(), "scripts/container-healthcheck.mjs")).href
);

async function withHttpServer<T>(handler: RequestListener, run: (url: string) => Promise<T>) {
  const server = createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    return await run(`http://127.0.0.1:${address.port}/api/health`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

const ready = { app: "jamly", ok: true, supabase: { status: "ready" } };
const fixtures = [
  ["ready application", 200, ready, true],
  ["demo application", 200, { ...ready, supabase: { status: "not_configured" } }, true],
  ["missing schema is live but not ready", 200, { ...ready, ok: false, supabase: { status: "schema_missing" } }, true],
  ["dependency outage is live but not ready", 200, { ...ready, ok: false, supabase: { status: "unreachable" } }, true],
  ["Hostinger default HTML is not JAMLY", 200, "<!doctype html><title>Default page</title>", false],
  ["redirect to another page", 302, ready, false],
  ["404 carrying a copied health body", 404, ready, false],
  ["503 carrying a copied health body", 503, ready, false],
  ["another service's JSON", 200, { ...ready, app: "other-service" }, false],
  ["malformed JSON", 200, "{bad json", false],
  ["null JSON", 200, "null", false],
  ["missing health fields", 200, { app: "jamly", supabase: { status: "ready" } }, false],
  ["unknown dependency state", 200, { ...ready, supabase: { status: "invented" } }, false],
  ["oversized valid JSON", 200, { ...ready, padding: "a".repeat(17000) }, false]
] as const;

for (const [name, status, body, expected] of fixtures) {
  test(`container liveness: ${name}`, async () => {
    const { checkLiveness } = await probe;
    await withHttpServer(
      (_request, response) => {
        response.writeHead(status, {
          "Content-Type": typeof body === "string" ? "text/html" : "application/json"
        });
        response.end(typeof body === "string" ? body : JSON.stringify(body));
      },
      async (url) => assert.equal(await checkLiveness(url, 1000), expected)
    );
  });
}

test("container liveness: a server that never responds reaches the deadline", async () => {
  const { checkLiveness } = await probe;
  let received = false;
  await withHttpServer(
    () => {
      received = true;
    },
    async (url) => {
      assert.equal(await checkLiveness(url, 100), false);
      assert.equal(received, true, "the deadline must cover an accepted stalled request");
    }
  );
});

test("container liveness: a truncated response cannot pass", async () => {
  const { checkLiveness } = await probe;
  await withHttpServer(
    (_request, response) => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.write('{"app":"jamly"');
      response.destroy();
    },
    async (url) => assert.equal(await checkLiveness(url, 1000), false)
  );
});

test("container liveness: a closed local listener fails without throwing", async () => {
  const { checkLiveness } = await probe;
  const url = await withHttpServer(
    (_request, response) => response.end(JSON.stringify(ready)),
    async (url) => url
  );
  assert.equal(await checkLiveness(url, 1000), false);
});
