"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Grid2X2,
  List,
  Search,
  SlidersHorizontal,
  WandSparkles,
  X
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
  type InputHTMLAttributes
} from "react";
import { ListingCard } from "@/components/listing-card";
import { useI18n } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorNotice, Skeleton } from "@/components/ui/surface";
import { listings as demoListings } from "@/lib/data";
import { localizeListing } from "@/lib/i18n";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { useSavedSearches } from "@/lib/use-saved-searches";
import { listingGenreOptions } from "@/lib/marketplace-config";
import {
  FILE_FORMATS,
  MUSICAL_KEYS,
  PRODUCT_CATEGORIES,
  SERVICE_CATEGORIES,
  VOCAL_TYPES,
  commerceCategoryLabel
} from "@/lib/listing-commerce";
import {
  filterLocalMarketplace,
  marketplaceSearchParams,
  readMarketplaceFilters,
  searchMarketplace,
  type MarketplaceFilters,
  type MarketplaceResult
} from "@/lib/marketplace-search";

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; result: MarketplaceResult; demo: boolean };

export function MarketplaceExplorer({
  mode = "discover",
  initialQuery = ""
}: {
  mode?: "discover" | "beats" | "services";
  initialQuery?: string;
}) {
  const { language, currencyCode, usdTryRate } = useI18n();
  const tr = language === "tr";
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const paramsString = params.toString();
  // The URL remains authoritative after clearing a server-supplied initial q.
  void initialQuery;
  const filters = useMemo(
    () => readMarketplaceFilters(new URLSearchParams(paramsString), mode),
    [paramsString, mode]
  );
  const requestKey = useMemo(() => {
    const query = marketplaceSearchParams(filters);
    query.delete("view");
    return query.toString();
  }, [filters]);
  const requestFilters = useMemo(
    () => readMarketplaceFilters(new URLSearchParams(requestKey), mode),
    [requestKey, mode]
  );
  const [searchDraft, setSearchDraft] = useState(filters.q);
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [saved, setSaved] = useState(false);
  const savedSearches = useSavedSearches();

  useEffect(() => {
    setSearchDraft(filters.q);
    setSaved(false);
  }, [filters.q]);
  useEffect(() => {
    let active = true;
    const client = getSupabaseBrowserClient();
    setLoad({ status: "loading" });
    setSaved(false);
    if (!client) {
      setLoad({
        status: "ready",
        result: filterLocalMarketplace(demoListings, requestFilters),
        demo: true
      });
      return;
    }
    void searchMarketplace(client, requestFilters)
      .then((result) => {
        if (active) setLoad({ status: "ready", result, demo: false });
      })
      .catch((error) => {
        if (active)
          setLoad({
            status: "error",
            message: error instanceof Error ? error.message : "The catalogue could not be loaded."
          });
      });
    return () => {
      active = false;
    };
  }, [requestFilters, reload]);

  const update = useCallback(
    (patch: Partial<MarketplaceFilters>, replace = false) => {
      const currentParams = new URLSearchParams(window.location.search);
      const current = readMarketplaceFilters(currentParams, mode);
      const next = readMarketplaceFilters(
        marketplaceSearchParams({ ...current, page: 1, ...patch }),
        mode
      );
      const query = marketplaceSearchParams(next);
      // Campaign attribution survives changes to the catalogue controls.
      for (const [key, value] of currentParams) if (key.startsWith("utm_")) query.set(key, value);
      const url = `${pathname}${query.size ? `?${query}` : ""}`;
      if (replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
    },
    [mode, pathname]
  );

  const pageCount =
    load.status === "ready" ? Math.max(1, Math.ceil(load.result.total / load.result.pageSize)) : 1;
  useEffect(() => {
    if (load.status === "ready" && !load.result.unavailableFilters && filters.page > pageCount)
      update({ page: pageCount }, true);
  }, [load, filters.page, pageCount, update]);

  const categories =
    filters.type === "product"
      ? PRODUCT_CATEGORIES
      : filters.type === "service"
        ? SERVICE_CATEGORIES
        : [...PRODUCT_CATEGORIES, ...SERVICE_CATEGORIES];
  const musicFields = filters.type !== "service";
  const serviceFields = filters.type !== "product";
  const vocalFields = ["recorded-vocals", "vocal-recording"].includes(filters.category);
  const factor = currencyCode === "TRY" ? usdTryRate : 1;
  const displayPrice = (value: number | null) =>
    value === null ? "" : Math.round(value * factor * 100) / 100;
  const parsePrice = (value: string) =>
    value.trim() ? Math.round((Number(value) / factor) * 100) / 100 : null;
  const activeCount = Object.entries(filters).filter(
    ([key, value]) =>
      !["q", "page", "sort", "view"].includes(key) &&
      value !== "" &&
      value !== null &&
      value !== false
  ).length;

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    update({ q: searchDraft.trim() });
  }
  function reset() {
    update({ ...readMarketplaceFilters(new URLSearchParams(), mode), view: filters.view });
  }
  function saveSearch() {
    savedSearches.save({
      label:
        filters.q ||
        (filters.category
          ? commerceCategoryLabel(filters.category, language)
          : tr
            ? "Müzik keşfi"
            : "Music discovery"),
      query: filters.q,
      category: "All",
      genre: filters.genre || "All",
      mood: "All",
      useCase: "All",
      maxPrice: String(filters.maxPrice ?? ""),
      commerceQuery: marketplaceSearchParams(filters).toString()
    });
    setSaved(true);
  }

  return (
    <div>
      <div className="mb-6 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2" aria-label={tr ? "İlan türü" : "Listing type"}>
          {(
            [
              { value: "", en: "All listings", tr: "Tüm ilanlar" },
              { value: "product", en: "Ready-made products", tr: "Hazır ürünler" },
              { value: "service", en: "Custom services", tr: "Özel hizmetler" }
            ] as const
          ).map((item) => (
            <Button
              key={item.value}
              variant={filters.type === item.value ? "primary" : "secondary"}
              aria-pressed={filters.type === item.value}
              onClick={() => {
                if (mode !== "discover") {
                  router.push(`/marketplace${item.value ? `?type=${item.value}` : ""}`);
                  return;
                }
                update({
                  type: item.value,
                  category: "",
                  vocalType: "",
                  minBpm: null,
                  maxBpm: null,
                  key: "",
                  maxDelivery: null,
                  license: ""
                });
              }}
            >
              {tr ? item.tr : item.en}
            </Button>
          ))}
        </div>
        <Link
          href="/jam-match"
          className="focus-ring inline-flex min-h-11 items-center gap-2 self-start rounded-md text-sm font-semibold text-jam-mint"
        >
          <WandSparkles size={17} />
          {tr ? "Kararsız mısın? JAM Match" : "Need a starting point? JAM Match"}
        </Link>
      </div>

      <section
        className="rounded-lg border border-white/12 bg-jam-panel p-4 sm:p-5"
        aria-label={tr ? "Pazar yeri filtreleri" : "Marketplace filters"}
      >
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <form onSubmit={submitSearch} role="search" className="flex min-w-0 items-end gap-2">
            <FilterField
              label={tr ? "İlan veya üretici ara" : "Search listings or creators"}
              className="min-w-0 flex-1"
            >
              <input
                type="search"
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                className="input-field"
                placeholder={tr ? "Beat, ses, uzmanlık…" : "A sound, a skill, a creator…"}
              />
            </FilterField>
            <Button type="submit" aria-label={tr ? "Ara" : "Search"}>
              <Search size={19} />
            </Button>
          </form>
          <FilterSelect
            label={tr ? "Kategori" : "Category"}
            value={filters.category}
            onChange={(category) => update({ category, vocalType: "" })}
            options={categories.map((item) => ({
              value: item.value,
              label: tr ? item.labelTr : item.labelEn
            }))}
            allLabel={tr ? "Tüm kategoriler" : "All categories"}
          />
          <FilterField label={tr ? "Müzik türü" : "Genre"}>
            <FilterInput
              value={filters.genre}
              onCommit={(genre) => update({ genre, subgenre: "" })}
              list="marketplace-genres"
              maxLength={100}
              className="input-field"
              placeholder={tr ? "Tüm türler" : "All genres"}
            />
            <datalist id="marketplace-genres">
              {listingGenreOptions.map((value) => (
                <option key={value} value={value} />
              ))}
            </datalist>
          </FilterField>
        </div>

        <details className="mt-4 border-t border-white/10 pt-3">
          <summary className="focus-ring flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-sm text-sm font-semibold text-content">
            <SlidersHorizontal size={17} />
            {tr ? "Gelişmiş filtreler" : "Advanced filters"}
            {activeCount > 0 ? (
              <span className="rounded bg-jam-blue/15 px-2 py-0.5 text-xs text-jam-mint">
                {activeCount}
              </span>
            ) : null}
            <span className="ml-auto text-xs font-normal text-content-secondary">
              {tr ? "Göster / gizle" : "Show / hide"}
            </span>
          </summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FilterField label={tr ? "Alt tür" : "Subgenre"}>
              <FilterInput
                value={filters.subgenre}
                onCommit={(value) => update({ subgenre: value })}
                maxLength={100}
                className="input-field"
                placeholder={tr ? "Örn. melodic trap" : "e.g. melodic trap"}
              />
            </FilterField>
            <FilterField label={`${tr ? "En düşük fiyat" : "Minimum price"} (${currencyCode})`}>
              <FilterInput
                type="number"
                min="0"
                step="0.01"
                value={displayPrice(filters.minPrice)}
                onCommit={(value) => update({ minPrice: parsePrice(value) })}
                className="input-field"
                placeholder={tr ? "Sınır yok" : "Any"}
              />
            </FilterField>
            <FilterField label={`${tr ? "En yüksek fiyat" : "Maximum price"} (${currencyCode})`}>
              <FilterInput
                type="number"
                min="0"
                step="0.01"
                value={displayPrice(filters.maxPrice)}
                onCommit={(value) => update({ maxPrice: parsePrice(value) })}
                className="input-field"
                placeholder={tr ? "Sınır yok" : "Any"}
              />
            </FilterField>
            <FilterSelect
              label={tr ? "Puan" : "Rating"}
              value={filters.minRating === null ? "" : String(filters.minRating)}
              onChange={(value) => update({ minRating: value ? Number(value) : null })}
              options={[4.5, 4, 3].map((value) => ({ value: String(value), label: `${value}+` }))}
              allLabel={tr ? "Tüm puanlar" : "Any rating"}
            />
            {musicFields ? (
              <>
                <FilterField label={tr ? "En düşük BPM" : "Minimum BPM"}>
                  <FilterInput
                    type="number"
                    min="40"
                    max="240"
                    value={filters.minBpm ?? ""}
                    onCommit={(value) => update({ minBpm: value ? Number(value) : null })}
                    className="input-field"
                  />
                </FilterField>
                <FilterField label={tr ? "En yüksek BPM" : "Maximum BPM"}>
                  <FilterInput
                    type="number"
                    min="40"
                    max="240"
                    value={filters.maxBpm ?? ""}
                    onCommit={(value) => update({ maxBpm: value ? Number(value) : null })}
                    className="input-field"
                  />
                </FilterField>
                <FilterSelect
                  label={tr ? "Müzikal ton" : "Musical key"}
                  value={filters.key}
                  onChange={(key) => update({ key })}
                  options={MUSICAL_KEYS.map((value) => ({ value, label: value }))}
                  allLabel={tr ? "Tüm tonlar" : "Any key"}
                />
              </>
            ) : null}
            {serviceFields ? (
              <FilterSelect
                label={tr ? "Teslim süresi" : "Delivery time"}
                value={filters.maxDelivery === null ? "" : String(filters.maxDelivery)}
                onChange={(value) => update({ maxDelivery: value ? Number(value) : null })}
                options={[1, 3, 7, 14, 30].map((days) => ({
                  value: String(days),
                  label: tr ? `${days} gün içinde` : `Within ${days} day${days === 1 ? "" : "s"}`
                }))}
                allLabel={tr ? "Tüm süreler" : "Any delivery"}
              />
            ) : null}
            <FilterField label={tr ? "Üretici konumu" : "Creator location"}>
              <FilterInput
                value={filters.location}
                onCommit={(value) => update({ location: value })}
                className="input-field"
                placeholder={tr ? "Şehir veya ülke" : "City or country"}
                maxLength={100}
              />
            </FilterField>
            {vocalFields ? (
              <FilterSelect
                label={tr ? "Vokal türü" : "Vocal type"}
                value={filters.vocalType}
                onChange={(vocalType) => update({ vocalType })}
                options={VOCAL_TYPES.map((value) => ({ value, label: value }))}
                allLabel={tr ? "Tüm vokaller" : "Any vocal type"}
              />
            ) : null}
            <FilterSelect
              label={tr ? "Dosya biçimi" : "File format"}
              value={filters.format}
              onChange={(format) => update({ format })}
              options={FILE_FORMATS.map((value) => ({ value, label: value }))}
              allLabel={tr ? "Tüm biçimler" : "Any format"}
            />
            {musicFields ? (
              <FilterField label={tr ? "Lisans türü" : "License type"}>
                <FilterInput
                  value={filters.license}
                  onCommit={(value) => update({ license: value })}
                  className="input-field"
                  maxLength={100}
                  placeholder={tr ? "Örn. royalty-free" : "e.g. royalty-free"}
                />
              </FilterField>
            ) : null}
          </div>
        </details>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-content-secondary">
            <input
              type="checkbox"
              checked={filters.verified}
              onChange={(event) => update({ verified: event.target.checked })}
              className="focus-ring h-4 w-4 accent-jam-blue"
            />
            {tr ? "Doğrulanmış üreticiler" : "Verified creators"}
          </label>
          <Button variant="ghost" onClick={reset}>
            <X size={16} />
            {tr ? "Filtreleri temizle" : "Clear filters"}
          </Button>
          <Button variant="ghost" className="sm:ml-auto" onClick={saveSearch}>
            <BookmarkPlus size={16} />
            {saved ? (tr ? "Kaydedildi" : "Saved") : tr ? "Aramayı kaydet" : "Save search"}
          </Button>
        </div>
        {savedSearches.searches.length ? (
          <div
            className="mt-2 flex flex-wrap gap-2"
            aria-label={tr ? "Kayıtlı aramalar" : "Saved searches"}
          >
            {savedSearches.searches.slice(0, 4).map((search) => (
              <button
                key={search.id}
                type="button"
                onClick={() => {
                  const restored = search.commerceQuery
                    ? readMarketplaceFilters(new URLSearchParams(search.commerceQuery), mode)
                    : readMarketplaceFilters(
                        new URLSearchParams({
                          q: search.query,
                          genre: search.genre === "All" ? "" : search.genre,
                          maxPrice: search.maxPrice
                        }),
                        mode
                      );
                  update(restored);
                }}
                className="focus-ring min-h-11 max-w-60 truncate rounded-md border border-white/10 px-3 text-xs text-content-secondary hover:text-white"
              >
                {search.label}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <div id="marketplace-results" className="scroll-mt-24">
        <div className="my-6 flex flex-wrap items-end justify-between gap-4">
          <p role="status" aria-live="polite" className="text-sm text-content-secondary">
            {load.status === "ready" ? (
              <>
                <strong className="font-semibold text-content">{load.result.total}</strong>{" "}
                {tr ? "ilan bulundu" : "listings found"}
                {load.demo ? (
                  <span className="ml-2">· {tr ? "Demo kataloğu" : "Demo catalogue"}</span>
                ) : null}
              </>
            ) : load.status === "loading" ? (
              tr ? (
                "İlanlar yükleniyor…"
              ) : (
                "Loading listings…"
              )
            ) : (
              ""
            )}
          </p>
          <div className="flex items-end gap-3">
            <FilterSelect
              label={tr ? "Sıralama" : "Sort by"}
              value={filters.sort}
              onChange={(sort) => update({ sort: sort as MarketplaceFilters["sort"] })}
              options={[
                { value: "relevance", label: tr ? "Alaka düzeyi" : "Relevance" },
                { value: "popular", label: tr ? "Popülerlik" : "Popularity" },
                { value: "newest", label: tr ? "En yeni" : "Newest" },
                { value: "price_asc", label: tr ? "Fiyat: artan" : "Price: low to high" },
                { value: "price_desc", label: tr ? "Fiyat: azalan" : "Price: high to low" },
                { value: "rating", label: tr ? "En yüksek puan" : "Top rated" }
              ]}
            />
            <div
              className="flex rounded-md border border-white/12"
              aria-label={tr ? "Görünüm" : "View"}
            >
              <Button
                variant="ghost"
                aria-label={tr ? "Izgara görünümü" : "Grid view"}
                aria-pressed={filters.view === "grid"}
                className={filters.view === "grid" ? "bg-white/10" : ""}
                onClick={() => update({ view: "grid", page: filters.page })}
              >
                <Grid2X2 size={18} />
              </Button>
              <Button
                variant="ghost"
                aria-label={tr ? "Liste görünümü" : "List view"}
                aria-pressed={filters.view === "list"}
                className={filters.view === "list" ? "bg-white/10" : ""}
                onClick={() => update({ view: "list", page: filters.page })}
              >
                <List size={18} />
              </Button>
            </div>
          </div>
        </div>
        {load.status === "ready" && load.result.legacy ? (
          <p className="mb-5 rounded-md border border-white/12 bg-jam-panel p-4 text-sm leading-6 text-content-secondary">
            {load.result.unavailableFilters
              ? tr
                ? "Bu katalogda gelişmiş filtreler henüz kullanılamıyor. Mevcut ilanlarda arama yapmak için filtreleri temizleyin."
                : "Advanced filters are not enabled for this catalogue yet. Clear filters to browse and search existing listings."
              : tr
                ? "Mevcut katalog gösteriliyor. Yeni ürün kategorileri ve gelişmiş filtreler katalog güncellemesiyle açılacak."
                : "Showing the existing catalogue. New product categories and advanced filters become available with the catalogue upgrade."}
          </p>
        ) : null}
        {load.status === "loading" ? (
          <div
            className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            aria-label={tr ? "İlanlar yükleniyor" : "Loading listings"}
          >
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="rounded-lg border border-white/10 p-4">
                <Skeleton className="aspect-[4/3] w-full" />
                <Skeleton className="mt-5 h-5 w-3/4" />
                <Skeleton className="mt-3 h-4 w-1/2" />
              </div>
            ))}
          </div>
        ) : load.status === "error" ? (
          <ErrorNotice
            title={tr ? "Katalog yüklenemedi" : "Catalogue could not be loaded"}
            message={load.message}
            action={
              <Button onClick={() => setReload((value) => value + 1)}>
                {tr ? "Tekrar dene" : "Retry"}
              </Button>
            }
          />
        ) : load.result.items.length ? (
          <div
            className={
              filters.view === "list"
                ? "grid gap-4"
                : "grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            }
          >
            {load.result.items.map((listing) => (
              <ListingCard
                key={listing.id}
                listing={localizeListing(listing, language)}
                layout={filters.view}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            title={tr ? "Bu aramada ilan bulunamadı" : "No listings match this search"}
            description={
              tr
                ? "Daha geniş bir arama deneyin veya filtreleri temizleyin."
                : "Try a broader search or clear your filters."
            }
            action={<Button onClick={reset}>{tr ? "Filtreleri temizle" : "Clear filters"}</Button>}
          />
        )}
        {load.status === "ready" && load.result.total > 0 ? (
          <nav
            aria-label={tr ? "İlan sayfaları" : "Listing pages"}
            className="mt-8 flex flex-wrap items-center justify-center gap-4"
          >
            <Button
              variant="secondary"
              disabled={filters.page <= 1}
              onClick={() => update({ page: filters.page - 1 })}
            >
              <ChevronLeft size={17} />
              {tr ? "Önceki" : "Previous"}
            </Button>
            <span className="text-sm text-content-secondary">
              {tr ? "Sayfa" : "Page"} {filters.page} / {pageCount}
            </span>
            <Button
              variant="secondary"
              disabled={filters.page >= pageCount}
              onClick={() => update({ page: filters.page + 1 })}
            >
              {tr ? "Sonraki" : "Next"}
              <ChevronRight size={17} />
            </Button>
          </nav>
        ) : null}
      </div>
    </div>
  );
}

function FilterField({
  label,
  children,
  className = ""
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label
      className={`flex min-w-0 flex-col gap-1.5 text-xs font-medium text-content-secondary ${className}`}
    >
      <span>{label}</span>
      {children}
    </label>
  );
}
function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  allLabel?: string;
}) {
  return (
    <FilterField label={label}>
      <select
        className="input-field min-w-0 max-w-full truncate pr-7"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {allLabel ? <option value="">{allLabel}</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FilterField>
  );
}

function FilterInput({
  value,
  onCommit,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string | number;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <input
      {...props}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== String(value)) onCommit(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          if (draft !== String(value)) onCommit(draft);
        }
      }}
    />
  );
}
