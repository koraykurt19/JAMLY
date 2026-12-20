import { getSupabaseConfig } from "@/lib/supabase";
import type { JamlySupabaseClient } from "@/lib/supabase";
import { assertPrivateDeliverables } from "@/lib/commerce-security-client";

export type ListingAssetKind = "preview" | "cover" | "mp3" | "unlimited" | "exclusive" | "product";
export type ListingAssetFile = { kind: ListingAssetKind; file: File };
export type UploadedListingAsset = {
  kind: ListingAssetKind;
  bucket: "audio-previews" | "listing-covers" | "license-deliverables";
  path: string;
  publicUrl?: string;
};
export type ListingUploadProgress = {
  kind: ListingAssetKind;
  fileName: string;
  loaded: number;
  total: number;
};
export type ListingUploadRequest = {
  url: string;
  token: string;
  apiKey: string;
  file: File;
  contentType: string;
  signal?: AbortSignal;
  onProgress: (loaded: number, total: number) => void;
};

export class ListingUploadError extends Error {
  constructor(
    public readonly status: number | null,
    message: string
  ) {
    super(message);
    this.name = "ListingUploadError";
  }
}

const MB = 1024 * 1024;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rules: Record<ListingAssetKind, { maxSize: number; types: Record<string, string> }> = {
  preview: { maxSize: 25 * MB, types: { mp3: "audio/mpeg", wav: "audio/wav" } },
  cover: {
    maxSize: 8 * MB,
    types: { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }
  },
  mp3: { maxSize: 80 * MB, types: { mp3: "audio/mpeg" } },
  unlimited: { maxSize: 500 * MB, types: { zip: "application/zip" } },
  exclusive: { maxSize: 500 * MB, types: { zip: "application/zip" } },
  product: { maxSize: 500 * MB, types: { zip: "application/zip" } }
};

export function validateListingAsset(
  kind: ListingAssetKind,
  file: Pick<File, "name" | "size" | "type">
): string | null {
  const rule = rules[kind];
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const contentType = rule.types[extension];
  if (!contentType) return "unsupported_format";
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > rule.maxSize)
    return "invalid_size";
  const mime = file.type.toLowerCase().split(";")[0];
  const accepted = new Set([contentType, "", "application/octet-stream"]);
  if (contentType === "application/zip") accepted.add("application/x-zip-compressed");
  if (contentType === "audio/wav") accepted.add("audio/x-wav");
  if (!accepted.has(mime)) return "invalid_mime";
  return null;
}

export function listingAssetContentType(kind: ListingAssetKind, file: Pick<File, "name">) {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const contentType = rules[kind].types[extension];
  if (!contentType) throw new Error("Unsupported file format.");
  return contentType;
}

export function listingAssetAccept(kind: ListingAssetKind) {
  return Object.keys(rules[kind].types)
    .map((extension) => `.${extension}`)
    .join(",");
}

export function listingAssetMaxMegabytes(kind: ListingAssetKind) {
  return rules[kind].maxSize / MB;
}

/** Uses the installed Storage SDK's multipart contract, with actual XHR progress. */
export function uploadListingFile(request: ListingUploadRequest): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const cleanup = () => request.signal?.removeEventListener("abort", abort);
    xhr.open("POST", request.url);
    xhr.timeout = 15 * 60 * 1000;
    xhr.setRequestHeader("Authorization", `Bearer ${request.token}`);
    xhr.setRequestHeader("apikey", request.apiKey);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) request.onProgress(event.loaded, event.total);
    };
    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else {
        // Storage errors can contain request metadata; expose only the status.
        reject(new ListingUploadError(xhr.status, `File upload failed (HTTP ${xhr.status}).`));
      }
    };
    xhr.onerror = () => {
      cleanup();
      reject(new ListingUploadError(null, "File upload connection failed."));
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(new ListingUploadError(null, "File upload timed out."));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new DOMException("Upload cancelled.", "AbortError"));
    };
    if (request.signal?.aborted) {
      cleanup();
      reject(new DOMException("Upload cancelled.", "AbortError"));
      return;
    }
    request.signal?.addEventListener("abort", abort, { once: true });
    const body = new FormData();
    body.append("cacheControl", "3600");
    body.append(
      "",
      request.file.slice(0, request.file.size, request.contentType),
      request.file.name
    );
    xhr.send(body);
  });
}

/** Uploads immutable objects; rollback never includes any previously saved path. */
export async function uploadListingAssets({
  client,
  ownerId,
  listingId,
  files,
  signal,
  onProgress,
  transport = uploadListingFile,
  config = getSupabaseConfig()
}: {
  client: JamlySupabaseClient;
  ownerId: string;
  listingId: string;
  files: ListingAssetFile[];
  signal?: AbortSignal;
  onProgress?: (progress: ListingUploadProgress) => void;
  transport?: (request: ListingUploadRequest) => Promise<void>;
  config?: { url: string; anonKey: string } | null;
}) {
  if (!uuidPattern.test(ownerId) || !uuidPattern.test(listingId))
    throw new Error("Invalid upload owner or listing.");
  if (!config) throw new Error("Storage is not configured.");
  const origin = new URL(config.url);
  if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash
  )
    throw new Error("Invalid storage configuration.");
  for (const { kind, file } of files) {
    const error = validateListingAsset(kind, file);
    if (error) throw new Error(`Invalid ${kind} file (${error}).`);
  }
  if (new Set(files.map((file) => file.kind)).size !== files.length)
    throw new Error("Duplicate upload kind.");
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || userData.user?.id !== ownerId)
    throw new Error("The current account does not own this upload.");
  const { data: sessionData } = await client.auth.getSession();
  if (sessionData.session?.user.id !== ownerId || !sessionData.session.access_token)
    throw new Error("Please sign in again before uploading.");
  if (files.some(({ kind }) => kind !== "cover" && kind !== "preview"))
    await assertPrivateDeliverables(client);
  const token = sessionData.session.access_token;
  const attempted: UploadedListingAsset[] = [];
  let rolledBack = false;
  const rollback = async (checkSavedReferences = true) => {
    if (rolledBack) return;
    rolledBack = true;
    let removable = attempted;
    if (checkSavedReferences && attempted.length) {
      // A save can commit even when its response is lost. Never remove an
      // object now referenced by that listing, and fail safe if this read fails.
      try {
        const { data, error } = await client
          .from("listings")
          .select(
            "audio_preview_url, cover_image_url, delivery_mp3_path, delivery_unlimited_path, delivery_exclusive_path"
          )
          .eq("id", listingId)
          .maybeSingle();
        if (error) return;
        const references = new Set(
          data ? Object.values(data).filter((value) => typeof value === "string") : []
        );
        removable = attempted.filter(
          (asset) =>
            !references.has(asset.path) && (!asset.publicUrl || !references.has(asset.publicUrl))
        );
      } catch {
        return;
      }
    }
    await Promise.allSettled(
      removable.map(({ bucket, path }) => client.storage.from(bucket).remove([path]))
    );
  };
  try {
    for (const { kind, file } of files) {
      if (signal?.aborted) throw new DOMException("Upload cancelled.", "AbortError");
      const bucket =
        kind === "cover"
          ? "listing-covers"
          : kind === "preview"
            ? "audio-previews"
            : "license-deliverables";
      const extension = file.name.split(".").pop()!.toLowerCase();
      const folder = bucket === "license-deliverables" ? `${kind}/` : "";
      const path = `${ownerId}/${listingId}/${folder}${crypto.randomUUID()}.${extension}`;
      const asset: UploadedListingAsset = { kind, bucket, path };
      attempted.push(asset);
      const objectUrl = new URL(
        `storage/v1/object/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`,
        `${origin.toString().replace(/\/$/, "")}/`
      );
      try {
        await transport({
          url: objectUrl.toString(),
          token,
          apiKey: config.anonKey,
          file,
          contentType: listingAssetContentType(kind, file),
          signal,
          onProgress: (loaded, total) => onProgress?.({ kind, fileName: file.name, loaded, total })
        });
      } catch (error) {
        // A conflict means the server already had that path; it was not created
        // by this attempt and must never enter rollback cleanup.
        if (error instanceof ListingUploadError && error.status === 409) attempted.pop();
        throw error;
      }
      if (bucket !== "license-deliverables")
        asset.publicUrl = client.storage.from(bucket).getPublicUrl(path).data.publicUrl;
      onProgress?.({ kind, fileName: file.name, loaded: file.size, total: file.size });
    }
    return { assets: attempted, rollback };
  } catch (error) {
    // No persistence call has happened during this upload phase.
    await rollback(false);
    throw error;
  }
}
