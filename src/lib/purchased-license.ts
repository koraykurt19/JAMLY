import { getBeatLicenseCopy, licenseLegalNotice } from "@/lib/beat-licenses";
import { getListingCommerce } from "@/lib/listing-commerce";
import type { BeatLicenseTier, Listing } from "@/lib/types";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function text(value: unknown) {
  return typeof value === "string" ? value : "";
}
function strings(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/** A purchased license must not change when today's listing is edited/archived. */
export function purchasedLicensePresentation(
  snapshotValue: unknown,
  listing: Listing | null,
  tier: BeatLicenseTier,
  language: "tr" | "en"
) {
  const snapshot = record(snapshotValue);
  const commerce = listing ? getListingCommerce(listing) : null;
  const productSnapshot =
    snapshot.version === "music-commerce-v1" ||
    (snapshot.kind === "product" && snapshot.category !== "beats");
  const tieredBeat =
    !productSnapshot && (snapshot.tier !== undefined || !commerce || commerce.category === "beats");
  const standard = getBeatLicenseCopy(tier, language);
  const capturedCopy = record(record(snapshot.copy)[language]);
  return {
    tieredBeat,
    name: tieredBeat
      ? text(capturedCopy.name) || standard.name
      : text(snapshot.licenseName) ||
        commerce?.licenseName ||
        (language === "tr" ? "Ürün lisansı" : "Product license"),
    qualifier: tieredBeat
      ? text(capturedCopy.qualifier) || standard.qualifier
      : text(record(snapshot.package).name),
    files: tieredBeat
      ? Array.isArray(capturedCopy.files)
        ? strings(capturedCopy.files)
        : standard.files
      : Array.isArray(snapshot.fileFormats)
        ? strings(snapshot.fileFormats)
        : (commerce?.fileFormats ?? []),
    legalNotice: tieredBeat
      ? text(record(snapshot.legalNotice)[language]) || licenseLegalNotice[language]
      : "",
    terms: tieredBeat ? strings(capturedCopy.terms).join("\n") : text(snapshot.licenseTerms)
  };
}
