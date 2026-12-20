import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import * as storagePolicy from "../src/lib/commerce-security-client";
import {
  listingAssetContentType,
  ListingUploadError,
  uploadListingFile,
  uploadListingAssets,
  validateListingAsset,
  type ListingUploadRequest
} from "../src/lib/listing-uploads";
import type { JamlySupabaseClient } from "../src/lib/supabase";

const owner = "11111111-1111-4111-8111-111111111111";
const listingId = "22222222-2222-4222-8222-222222222222";
const config = { url: "https://storage.example.test", anonKey: "public-test-key" };
afterEach(() => mock.restoreAll());

function boundary(currentOwner = owner) {
  const removed: Array<{ bucket: string; path: string }> = [];
  const publicCalls: string[] = [];
  let savedReferences: Record<string, string> | null = null;
  let referenceFailure = false;
  const client = {
    auth: {
      getUser: async () => ({ data: { user: { id: currentOwner } }, error: null }),
      getSession: async () => ({
        data: { session: { user: { id: currentOwner }, access_token: "test-only-token" } }
      })
    },
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({
                  data: savedReferences,
                  error: referenceFailure ? new Error("Reference read failed") : null
                })
              };
            }
          };
        }
      };
    },
    storage: {
      from(bucket: string) {
        return {
          remove: async (paths: string[]) => {
            paths.forEach((path) => removed.push({ bucket, path }));
            return { data: [], error: null };
          },
          getPublicUrl(path: string) {
            assert.notEqual(
              bucket,
              "license-deliverables",
              "private originals must never get a public URL"
            );
            publicCalls.push(bucket);
            return {
              data: { publicUrl: `${config.url}/storage/v1/object/public/${bucket}/${path}` }
            };
          }
        };
      }
    }
  } as unknown as JamlySupabaseClient;
  return {
    client,
    removed,
    publicCalls,
    setSavedReferences: (value: Record<string, string> | null) => {
      savedReferences = value;
    },
    failReferenceRead: () => {
      referenceFailure = true;
    }
  };
}

test("preview limits match the configured bucket and ZIP MIME is normalized", () => {
  assert.equal(
    validateListingAsset("preview", {
      name: "preview.mp3",
      type: "audio/mpeg",
      size: 25 * 1024 * 1024
    }),
    null
  );
  assert.equal(
    validateListingAsset("preview", {
      name: "preview.wav",
      type: "audio/x-wav",
      size: 25 * 1024 * 1024 + 1
    }),
    "invalid_size"
  );
  assert.equal(
    validateListingAsset("preview", { name: "preview.m4a", type: "audio/mp4", size: 100 }),
    "unsupported_format"
  );
  assert.equal(
    validateListingAsset("cover", { name: "cover.svg", type: "image/svg+xml", size: 100 }),
    "unsupported_format"
  );
  assert.equal(
    validateListingAsset("cover", { name: "cover.png", type: "text/html", size: 100 }),
    "invalid_mime"
  );
  assert.equal(
    validateListingAsset("preview", { name: "empty.mp3", type: "audio/mpeg", size: 0 }),
    "invalid_size"
  );
  assert.equal(
    validateListingAsset("product", {
      name: "bundle.ZIP",
      type: "application/octet-stream",
      size: 100
    }),
    null
  );
  assert.equal(listingAssetContentType("product", { name: "bundle.ZIP" }), "application/zip");
});

test("public previews and private deliverables use immutable owner paths and real progress", async () => {
  const { client, publicCalls, removed } = boundary();
  let privateChecks = 0;
  mock.method(storagePolicy, "assertPrivateDeliverables", async () => {
    privateChecks += 1;
  });
  const requests: ListingUploadRequest[] = [];
  const progress: Array<{ loaded: number; total: number }> = [];
  const result = await uploadListingAssets({
    client,
    ownerId: owner,
    listingId,
    config,
    files: [
      { kind: "preview", file: new File(["audio"], "preview.mp3", { type: "audio/mpeg" }) },
      { kind: "cover", file: new File(["image"], "cover.webp", { type: "image/webp" }) },
      {
        kind: "product",
        file: new File(["PK bundle"], "paid-original.zip", { type: "application/octet-stream" })
      }
    ],
    transport: async (request) => {
      assert.equal(privateChecks, 1);
      requests.push(request);
      request.onProgress(3, 9);
    },
    onProgress: (value) => progress.push({ loaded: value.loaded, total: value.total })
  });
  assert.equal(requests.length, 3);
  assert.equal(requests[2].contentType, "application/zip");
  assert.match(
    result.assets[2].path,
    new RegExp(`^${owner}/${listingId}/product/[0-9a-f-]+\\.zip$`)
  );
  assert.equal(result.assets[2].publicUrl, undefined);
  assert.deepEqual(publicCalls.sort(), ["audio-previews", "listing-covers"]);
  assert.ok(progress.some((value) => value.loaded === 3 && value.total === 9));
  assert.ok(requests.every((request) => new URL(request.url).origin === config.url));
  await result.rollback();
  await result.rollback();
  assert.equal(removed.length, 3, "rollback is idempotent and limited to this fresh batch");
  assert.deepEqual(
    removed.map((item) => item.path).sort(),
    result.assets.map((item) => item.path).sort()
  );
});

test("a later upload failure cleans only attempted fresh objects, never an old purchased path", async () => {
  const { client, removed } = boundary();
  mock.method(storagePolicy, "assertPrivateDeliverables", async () => undefined);
  let calls = 0;
  await assert.rejects(
    uploadListingAssets({
      client,
      ownerId: owner,
      listingId,
      config,
      files: [
        { kind: "mp3", file: new File(["a"], "track.mp3", { type: "audio/mpeg" }) },
        { kind: "unlimited", file: new File(["PK"], "track.zip", { type: "application/zip" }) },
        { kind: "exclusive", file: new File(["PK"], "exclusive.zip", { type: "application/zip" }) }
      ],
      transport: async () => {
        calls += 1;
        if (calls === 2) throw new Error("Connection failed");
      }
    }),
    /Connection failed/
  );
  assert.equal(calls, 2);
  assert.equal(removed.length, 2);
  assert.ok(removed.every((item) => item.path.startsWith(`${owner}/${listingId}/`)));
  assert.ok(removed.every((item) => !item.path.endsWith("previous-purchased-file.zip")));
});

test("unverifiable private storage stops the batch before any public or private upload", async () => {
  const { client, removed } = boundary();
  mock.method(storagePolicy, "assertPrivateDeliverables", async () => {
    throw new Error("Private storage is required");
  });
  let calls = 0;
  await assert.rejects(
    uploadListingAssets({
      client,
      ownerId: owner,
      listingId,
      config,
      files: [
        { kind: "cover", file: new File(["a"], "cover.png", { type: "image/png" }) },
        { kind: "product", file: new File(["PK"], "bundle.zip", { type: "application/zip" }) }
      ],
      transport: async () => {
        calls += 1;
      }
    }),
    /Private storage is required/
  );
  assert.equal(calls, 0);
  assert.equal(removed.length, 0);
});

test("owner/session mismatch and duplicate kinds fail without starting a transfer", async () => {
  const { client } = boundary("33333333-3333-4333-8333-333333333333");
  let calls = 0;
  const file = new File(["a"], "preview.mp3", { type: "audio/mpeg" });
  await assert.rejects(
    uploadListingAssets({
      client,
      ownerId: owner,
      listingId,
      config,
      files: [{ kind: "preview", file }],
      transport: async () => {
        calls += 1;
      }
    }),
    /does not own/
  );
  await assert.rejects(
    uploadListingAssets({
      client: boundary().client,
      ownerId: owner,
      listingId,
      config,
      files: [
        { kind: "preview", file },
        { kind: "preview", file }
      ],
      transport: async () => {
        calls += 1;
      }
    }),
    /Duplicate/
  );
  assert.equal(calls, 0);
});

test("aborting between uploads rolls back the completed fresh object", async () => {
  const { client, removed } = boundary();
  const controller = new AbortController();
  await assert.rejects(
    uploadListingAssets({
      client,
      ownerId: owner,
      listingId,
      config,
      signal: controller.signal,
      files: [
        { kind: "preview", file: new File(["a"], "preview.mp3", { type: "audio/mpeg" }) },
        { kind: "cover", file: new File(["a"], "cover.png", { type: "image/png" }) }
      ],
      transport: async () => {
        controller.abort();
      }
    }),
    /cancelled/
  );
  assert.equal(removed.length, 1);
});

test("XHR transport reports actual upload events and sends normalized multipart data", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "XMLHttpRequest");
  const instances: FakeXhr[] = [];
  class FakeXhr {
    status = 201;
    timeout = 0;
    headers = new Map<string, string>();
    body: FormData | undefined;
    upload: {
      onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void;
    } = {};
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    constructor() {
      instances.push(this);
    }
    open(method: string, url: string) {
      assert.equal(method, "POST");
      assert.equal(url, `${config.url}/storage/v1/object/license-deliverables/path.zip`);
    }
    setRequestHeader(key: string, value: string) {
      this.headers.set(key, value);
    }
    send(body: FormData) {
      this.body = body;
      this.upload.onprogress?.({ lengthComputable: true, loaded: 37, total: 100 });
      queueMicrotask(() => this.onload?.());
    }
    abort() {
      this.onabort?.();
    }
  }
  Object.defineProperty(globalThis, "XMLHttpRequest", { configurable: true, value: FakeXhr });
  const progress: Array<[number, number]> = [];
  try {
    await uploadListingFile({
      url: `${config.url}/storage/v1/object/license-deliverables/path.zip`,
      apiKey: "public-test-key",
      token: "test-only-token",
      file: new File(["PK bundle"], "bundle.zip", { type: "application/octet-stream" }),
      contentType: "application/zip",
      onProgress: (loaded, total) => progress.push([loaded, total])
    });
    const instance = instances[0];
    assert.ok(instance);
    assert.deepEqual(progress, [[37, 100]]);
    assert.equal(instance.headers.get("x-upsert"), "false");
    assert.equal(instance.headers.get("Authorization"), "Bearer test-only-token");
    const body = instance.body;
    assert.ok(body);
    assert.equal(body.get("cacheControl"), "3600");
    assert.equal((body.get("") as File).type, "application/zip");
    assert.equal((body.get("") as File).name, "bundle.zip");
  } finally {
    if (original) Object.defineProperty(globalThis, "XMLHttpRequest", original);
    else Reflect.deleteProperty(globalThis, "XMLHttpRequest");
  }
});

test("rollback preserves committed media when the save response was lost", async () => {
  const stub = boundary();
  mock.method(storagePolicy, "assertPrivateDeliverables", async () => undefined);
  const result = await uploadListingAssets({
    client: stub.client,
    ownerId: owner,
    listingId,
    config,
    files: [
      { kind: "preview", file: new File(["audio"], "preview.mp3", { type: "audio/mpeg" }) },
      { kind: "product", file: new File(["PK"], "bundle.zip", { type: "application/zip" }) }
    ],
    transport: async () => undefined
  });
  stub.setSavedReferences({
    audio_preview_url: result.assets[0].publicUrl!,
    delivery_mp3_path: result.assets[1].path
  });
  await result.rollback();
  assert.equal(
    stub.removed.length,
    0,
    "a committed listing's assets must survive an ambiguous response"
  );
});

test("rollback retains fresh objects if it cannot establish whether they were committed", async () => {
  const stub = boundary();
  const result = await uploadListingAssets({
    client: stub.client,
    ownerId: owner,
    listingId,
    config,
    files: [{ kind: "cover", file: new File(["image"], "cover.png", { type: "image/png" }) }],
    transport: async () => undefined
  });
  stub.failReferenceRead();
  await result.rollback();
  assert.equal(
    stub.removed.length,
    0,
    "an orphan is safer than deleting a possibly committed object"
  );
});

test("a storage conflict never deletes the object that already occupied that path", async () => {
  const stub = boundary();
  let calls = 0;
  await assert.rejects(
    uploadListingAssets({
      client: stub.client,
      ownerId: owner,
      listingId,
      config,
      files: [
        { kind: "preview", file: new File(["a"], "preview.mp3", { type: "audio/mpeg" }) },
        { kind: "cover", file: new File(["a"], "cover.png", { type: "image/png" }) }
      ],
      transport: async () => {
        calls += 1;
        if (calls === 2) throw new ListingUploadError(409, "File upload failed (HTTP 409).");
      }
    }),
    /HTTP 409/
  );
  assert.equal(stub.removed.length, 1);
  assert.equal(stub.removed[0].bucket, "audio-previews");
});

test("XHR transport rejects an already cancelled upload without sending credentials", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "XMLHttpRequest");
  let sent = 0;
  class FakeXhr {
    timeout = 0;
    upload = {};
    open() {}
    setRequestHeader() {}
    send() {
      sent += 1;
    }
    abort() {}
  }
  Object.defineProperty(globalThis, "XMLHttpRequest", { configurable: true, value: FakeXhr });
  const controller = new AbortController();
  controller.abort();
  try {
    await assert.rejects(
      uploadListingFile({
        url: `${config.url}/storage/v1/object/audio-previews/path.mp3`,
        apiKey: "public-test-key",
        token: "test-only-token",
        file: new File(["audio"], "audio.mp3", { type: "audio/mpeg" }),
        contentType: "audio/mpeg",
        signal: controller.signal,
        onProgress: () => undefined
      }),
      /cancelled/
    );
    assert.equal(sent, 0);
  } finally {
    if (original) Object.defineProperty(globalThis, "XMLHttpRequest", original);
    else Reflect.deleteProperty(globalThis, "XMLHttpRequest");
  }
});
