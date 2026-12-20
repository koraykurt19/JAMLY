"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Check,
  Disc3,
  FileAudio,
  Guitar,
  Headphones,
  MessageCircle,
  Mic2,
  PenLine,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  Users,
  WandSparkles
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { CategoryCard } from "@/components/category-card";
import { CreatorCard } from "@/components/creator-card";
import { ListingCard } from "@/components/listing-card";
import { SectionHeading } from "@/components/section-heading";
import { useI18n } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { EmptyState, Skeleton } from "@/components/ui/surface";
import { localizeCreator, localizeListing } from "@/lib/i18n";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase";
import { fetchCreators, fetchMarketplaceListings } from "@/lib/supabase-data";
import type { Creator, Listing } from "@/lib/types";

const heroImage =
  "https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=1200&q=85";

type HomeDataState =
  | { status: "loading" }
  | { status: "ready"; listings: Listing[]; creators: Creator[] }
  | { status: "error" };

export default function LandingPage() {
  const { language } = useI18n();
  const router = useRouter();
  const tr = language === "tr";
  const [search, setSearch] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [dataState, setDataState] = useState<HomeDataState>(() =>
    isSupabaseConfigured() ? { status: "loading" } : { status: "ready", listings: [], creators: [] }
  );

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    // The homepage never presents illustrative artists as a real community.
    if (!client) return;
    let active = true;
    setDataState({ status: "loading" });
    Promise.all([fetchMarketplaceListings(client), fetchCreators(client)])
      .then(([listings, creators]) => {
        if (active)
          setDataState({
            status: "ready",
            listings: listings.filter((listing) => listing.isActive && !listing.exclusiveSold),
            creators
          });
      })
      .catch(() => {
        if (active) setDataState({ status: "error" });
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const listings = useMemo(
    () =>
      dataState.status === "ready"
        ? dataState.listings.map((listing) => localizeListing(listing, language))
        : [],
    [dataState, language]
  );
  const creators = useMemo(
    () =>
      dataState.status === "ready"
        ? dataState.creators.map((creator) => localizeCreator(creator, language))
        : [],
    [dataState, language]
  );
  const creatorById = useMemo(
    () => new Map(creators.map((creator) => [creator.id, creator])),
    [creators]
  );
  // Preserve the existing catalogue selection logic; copy does not imply
  // measured popularity when the live mapper has no engagement data.
  const featuredListings = useMemo(() => rankListings(listings).slice(0, 4), [listings]);
  const featuredCreators = useMemo(
    () =>
      [...creators]
        .sort(
          (a, b) => Number(b.verified) - Number(a.verified) || b.profileStrength - a.profileStrength
        )
        .slice(0, 4),
    [creators]
  );
  const hasTrendSignals = listings.some(
    (listing) => listing.analytics.plays > 0 || listing.analytics.saves > 0
  );

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();
    router.push(query ? `/discover?q=${encodeURIComponent(query)}` : "/discover");
  }

  const categories = [
    {
      href: "/beats",
      title: tr ? "Beatler" : "Beats",
      description: tr ? "Bir sonraki parçanın temeli." : "The foundation of your next track.",
      icon: Disc3
    },
    {
      href: "/services?category=vocal-recording",
      title: tr ? "Vokal" : "Vocals",
      description: tr ? "Doğru ses, doğru his." : "The right voice. The right feeling.",
      icon: Mic2
    },
    {
      href: "/services?category=mixing-mastering",
      title: "Mix & Master",
      description: tr ? "Her detayı duyur." : "Make every detail count.",
      icon: SlidersHorizontal
    },
    {
      href: "/services?category=songwriting",
      title: tr ? "Söz yazımı" : "Songwriting",
      description: tr ? "Fikrini bir şarkıya dönüştür." : "Turn an idea into a song.",
      icon: PenLine
    },
    {
      href: "/services?category=session-musicians",
      title: tr ? "Enstrüman" : "Instruments",
      description: tr ? "Kaydına canlı bir dokunuş." : "A human touch for your record.",
      icon: Guitar
    },
    {
      href: "/services?category=music-production",
      title: tr ? "Prodüksiyon" : "Production",
      description: tr ? "Sana özgü bir ses dünyası." : "A sound that is entirely yours.",
      icon: AudioLines
    }
  ];

  return (
    <div className="jamly-home">
      <section className="border-b border-white/10" aria-labelledby="home-title">
        <div className="home-shell grid items-center gap-9 py-10 md:grid-cols-[1.12fr_1fr] md:gap-10 md:py-12 lg:gap-16 lg:py-14">
          <div className="min-w-0">
            <p className="home-eyebrow">
              <span className="h-1.5 w-1.5 rounded-full bg-jam-blue" aria-hidden="true" />
              {tr ? "Bağımsız sesler. Ortak bir tutku." : "Independent sounds. Shared ambition."}
            </p>
            <h1
              id="home-title"
              lang="en"
              className="mt-5 text-[2.8rem] font-semibold leading-[1.03] tracking-[-0.055em] sm:text-[3.4rem] lg:text-[3.8rem]"
            >
              Make music.
              <br />
              <span className="text-jam-mint">Together.</span>
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-content-secondary">
              {tr
                ? "Beatini bul. Doğru üreticiyle tanış. Vokalden son mikse, fikrinin eksik parçasını tamamla."
                : "Find your beat. Meet your collaborator. From the first vocal to the final mix, find your missing piece."}
            </p>
            <form onSubmit={submitSearch} role="search" className="home-search mt-7">
              <label htmlFor="home-search" className="sr-only">
                {tr ? "Müzik ve üretici ara" : "Search music and creators"}
              </label>
              <Search size={20} className="ml-3 shrink-0 text-slate-500" aria-hidden="true" />
              <input
                id="home-search"
                type="search"
                name="q"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={
                  tr ? "Beat, vokal, miks veya üretici…" : "Beats, vocals, mixing or creators…"
                }
                className="h-12 min-w-0 flex-1 bg-transparent px-3 text-sm text-slate-950 outline-none placeholder:text-slate-600"
              />
              <button
                type="submit"
                className="focus-ring flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-md bg-jam-blue px-4 text-sm font-bold text-jam-ink transition-colors hover:bg-jam-mint"
              >
                <span className="hidden sm:inline">{tr ? "Ara" : "Search"}</span>
                <ArrowRight size={19} aria-hidden="true" />
                <span className="sr-only sm:hidden">{tr ? "Ara" : "Search"}</span>
              </button>
            </form>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="text-content-secondary">
                {tr ? "Keşfe başla" : "Start exploring"}
              </span>
              {["Afrobeat", "R&B", "Guitar"].map((query) => (
                <Link
                  key={query}
                  href={`/discover?q=${encodeURIComponent(query)}`}
                  className="focus-ring inline-flex min-h-11 items-center rounded-sm text-white underline decoration-white/25 underline-offset-4 hover:decoration-jam-blue"
                >
                  {query === "Guitar" && tr ? "Gitar" : query}
                </Link>
              ))}
            </div>
          </div>
          <figure className="home-studio relative hidden min-w-0 overflow-hidden rounded-xl md:block">
            <Image
              src={heroImage}
              alt={
                tr
                  ? "Mikrofon, gitar ve kayıt ekipmanlarıyla bir müzik stüdyosu"
                  : "A music studio with microphones, guitars and recording equipment"
              }
              fill
              priority
              sizes="(min-width: 1440px) 540px, (min-width: 768px) 45vw, 100vw"
              className="object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-jam-ink/90 via-transparent to-transparent" />
            <figcaption className="absolute inset-x-0 bottom-0 p-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/80">
                {tr ? "İlk notadan son dokunuşa" : "From first note to final touch"}
              </p>
              <div className="mt-3 flex items-end justify-between gap-4">
                <p className="max-w-60 text-xl font-medium leading-snug">
                  {tr ? "İyi müzik, bağlantıyla başlar." : "Good music starts with a connection."}
                </p>
                <div className="flex h-9 items-end gap-1" aria-hidden="true">
                  {[12, 23, 32, 19, 36, 27, 15, 23].map((height, index) => (
                    <span key={index} className="w-1 rounded-sm bg-jam-mint" style={{ height }} />
                  ))}
                </div>
              </div>
            </figcaption>
          </figure>
        </div>
      </section>

      <section className="home-shell home-section" aria-labelledby="categories-title">
        <SectionTop
          id="categories-title"
          eyebrow={tr ? "Sesine yer aç" : "Make room for your sound"}
          title={tr ? "Projenin neye ihtiyacı var?" : "What does your project need?"}
          href="/services"
          label={tr ? "Tüm hizmetler" : "All services"}
        />
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {categories.map((category) => (
            <CategoryCard key={category.href} {...category} />
          ))}
        </div>
      </section>

      <section className="home-shell pb-2" aria-labelledby="match-entry-title">
        <div className="home-match flex flex-col items-start gap-5 rounded-lg border border-jam-blue/30 px-6 py-6 sm:flex-row sm:items-center sm:justify-between md:px-8">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-jam-blue text-jam-ink">
              <WandSparkles size={22} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-jam-mint">
                JAM Match
              </p>
              <h2 id="match-entry-title" className="mt-1 text-xl font-semibold tracking-tight">
                {tr ? "Nereden başlayacağını birlikte bulalım." : "Find your starting point."}
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-content-secondary">
                {tr
                  ? "Beş kısa seçimle ihtiyacına, bütçene ve teslim hedefine uygun işleri keşfet."
                  : "Five quick choices to find work that fits your sound, budget and deadline."}
              </p>
            </div>
          </div>
          <Link
            href="/jam-match"
            className="home-link shrink-0 border-white/20 bg-white/[0.04] text-white"
          >
            {tr ? "Eşleşmeni bul" : "Find my match"}
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section
        id="creators"
        className="home-shell home-section scroll-mt-24"
        aria-labelledby="creators-title"
      >
        <SectionTop
          id="creators-title"
          eyebrow={tr ? "Üreticilerle tanış" : "Meet the makers"}
          title={tr ? "Birlikte üreteceğin kişi burada." : "Your next collaborator is here."}
          href="/discover"
          label={tr ? "Üretici keşfet" : "Explore creators"}
        />
        <p className="mt-3 max-w-xl text-sm leading-6 text-content-secondary">
          {tr
            ? "Portföyleri dinle, uzmanlıkları keşfet ve bir konuşmayla başla."
            : "Listen to their work, explore their specialties, and start a conversation."}
        </p>
        {dataState.status === "loading" ? (
          <HomeSkeletons kind="creator" label={tr ? "Üreticiler yükleniyor" : "Loading creators"} />
        ) : dataState.status === "error" ? (
          <HomeError tr={tr} onRetry={() => setReloadKey((key) => key + 1)} />
        ) : featuredCreators.length ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {featuredCreators.map((creator) => (
              <CreatorCard
                key={creator.id}
                creator={creator}
                previewListing={listings.find(
                  (listing) =>
                    listing.creatorId === creator.id && Boolean(listing.audioPreviewUrl.trim())
                )}
              />
            ))}
          </div>
        ) : (
          <HomeEmpty
            icon={<Users size={23} />}
            title={tr ? "Yeni bağlantılar için bir alan." : "A space for new connections."}
            description={
              tr
                ? "Yayınlanan üretici profilleri burada yer alacak. Sen de profilinle yerini alabilirsin."
                : "Published creator profiles will appear here. Make room for yours."
            }
            href="/account/profile"
            label={tr ? "Profilini oluştur" : "Build your profile"}
          />
        )}
      </section>

      <section className="border-y border-white/10 bg-jam-panel" aria-labelledby="listings-title">
        <div className="home-shell home-section">
          <SectionTop
            id="listings-title"
            eyebrow={tr ? "Dinle. Keşfet. İlham al." : "Listen. Discover. Get inspired."}
            title={
              hasTrendSignals
                ? tr
                  ? "JAMLY'de öne çıkanlar"
                  : "Trending on JAMLY"
                : tr
                  ? "Topluluktan yeni sesler"
                  : "Fresh from the community"
            }
            href="/marketplace"
            label={tr ? "Tüm ilanlar" : "Browse marketplace"}
          />
          <p className="mt-3 max-w-xl text-sm leading-6 text-content-secondary">
            {tr
              ? "Aktif beat ve hizmet ilanlarını dinleyerek keşfet. Kapsamı ve lisans seçeneklerini incele."
              : "Preview active beats and services. Explore the scope and compare license options."}
          </p>
          {dataState.status === "loading" ? (
            <HomeSkeletons kind="listing" label={tr ? "İlanlar yükleniyor" : "Loading listings"} />
          ) : dataState.status === "error" ? (
            <HomeError tr={tr} onRetry={() => setReloadKey((key) => key + 1)} />
          ) : featuredListings.length ? (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {featuredListings.map((listing) => (
                <ListingCard
                  key={listing.id}
                  listing={listing}
                  creatorVerified={Boolean(creatorById.get(listing.creatorId)?.verified)}
                  density="compact"
                />
              ))}
            </div>
          ) : (
            <HomeEmpty
              icon={<Headphones size={23} />}
              title={tr ? "Bir sonraki ses burada başlayacak." : "The next sound starts here."}
              description={
                tr
                  ? "Aktif ilanlar yayınlandığında burada görünecek. Kategorileri keşfet veya kendi işini yayınla."
                  : "Active listings will appear here as they are published. Explore the categories or share your own work."
              }
              href="/upload"
              label={tr ? "İşini yayınla" : "Share your work"}
            />
          )}
        </div>
      </section>

      <section className="home-shell home-section" aria-labelledby="how-title">
        <SectionHeading
          id="how-title"
          eyebrow={tr ? "JAMLY nasıl çalışır?" : "How JAMLY works"}
          title={tr ? "Fikirden iş birliğine." : "From idea to collaboration."}
        />
        <ol className="mt-8 grid gap-6 md:grid-cols-3 md:gap-10">
          {(tr
            ? [
                [
                  "Sesini keşfet",
                  "Beatleri dinle veya ihtiyacına uygun bir hizmet bul. JAM Match ile seçeneklerini daralt."
                ],
                [
                  "Aynı frekansta buluş",
                  "Portföyü, kapsamı ve lisansı incele. Üreticiyle mesajlaşarak detayları netleştir."
                ],
                [
                  "Birlikte üret",
                  "Talebini ilet; mesajlarını, siparişlerini ve iş birliği projelerini aynı yerde takip et."
                ]
              ]
            : [
                [
                  "Discover your sound",
                  "Preview beats or find the service you need. Let JAM Match help narrow the options."
                ],
                [
                  "Get on the same wavelength",
                  "Explore portfolios, scope and licenses. Message the creator to agree on the details."
                ],
                [
                  "Make it together",
                  "Send a request. Keep your messages, orders and collaboration projects in one place."
                ]
              ]
          ).map(([title, description], index) => (
            <li key={title} className="border-t border-white/15 pt-5">
              <span className="text-sm font-medium tabular-nums text-jam-mint">0{index + 1}</span>
              <h3 className="mt-3 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-content-secondary">{description}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-y border-white/10" aria-labelledby="trust-title">
        <div className="home-shell grid gap-7 py-8 lg:grid-cols-[0.8fr_2fr] lg:items-start">
          <div>
            <ShieldCheck size={22} className="text-jam-mint" aria-hidden="true" />
            <h2 id="trust-title" className="mt-3 text-lg font-semibold">
              {tr ? "Detaylar açık. İletişim doğrudan." : "Clear details. Direct connections."}
            </h2>
            <p className="mt-2 text-sm leading-6 text-content-secondary">
              {tr
                ? "Karar vermeden önce neyle çalışacağını bil."
                : "Know what you are working with before you decide."}
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-3">
            {[
              {
                icon: FileAudio,
                title: tr ? "Önce dinle" : "Listen first",
                copy: tr
                  ? "Mevcut ses önizlemelerini doğrudan dinle."
                  : "Play available audio previews before you reach out."
              },
              {
                icon: Check,
                title: tr ? "Lisansı incele" : "Compare licenses",
                copy: tr
                  ? "Beatlerde lisans kapsamını ve dosya seçeneklerini karşılaştır."
                  : "Review beat license terms and available file packages."
              },
              {
                icon: MessageCircle,
                title: tr ? "JAMLY'de konuş" : "Keep it on JAMLY",
                copy: tr
                  ? "Hesabınla giriş yap, üreticiyle platformda mesajlaş; gerektiğinde içerik bildir."
                  : "Sign in to message creators on the platform and report content when needed."
              }
            ].map(({ icon: Icon, title, copy }) => (
              <div key={title}>
                <Icon size={19} className="text-content-secondary" aria-hidden="true" />
                <h3 className="mt-3 text-sm font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-content-secondary">{copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        className="home-shell home-section"
        aria-label={tr ? "Bir sonraki adımın" : "Your next step"}
      >
        <div className="grid gap-8 md:grid-cols-2 md:gap-12">
          <div>
            <p className="home-eyebrow">{tr ? "Projen için" : "For your project"}</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight">
              {tr ? "Eksik parçanı bul." : "Find your missing piece."}
            </h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-content-secondary">
              {tr
                ? "Fikrini ileri taşıyacak beatleri ve müzik hizmetlerini keşfet."
                : "Explore beats and music services that move your idea forward."}
            </p>
            <Link
              href="/marketplace"
              className="home-link mt-5 border-transparent bg-jam-blue text-jam-ink hover:bg-jam-mint"
            >
              {tr ? "Pazaryerini keşfet" : "Explore marketplace"}
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>
          <div className="border-t border-white/10 pt-8 md:border-l md:border-t-0 md:pl-12 md:pt-0">
            <p className="home-eyebrow">{tr ? "Üreticiler için" : "For creators"}</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight">
              {tr ? "Sesinle yerini al." : "Your sound belongs here."}
            </h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-content-secondary">
              {tr
                ? "Portföyünü paylaş, hizmetlerini yayınla ve yeni iş birliklerine kapı aç."
                : "Share your portfolio, publish your services, and open the door to new collaborations."}
            </p>
            <Link
              href="/upload"
              className="home-link mt-5 border-white/20 text-white hover:border-jam-blue"
            >
              <Upload size={17} aria-hidden="true" />
              {tr ? "İşini paylaş" : "Share your work"}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

function SectionTop({
  id,
  eyebrow,
  title,
  href,
  label
}: {
  id: string;
  eyebrow: string;
  title: string;
  href: string;
  label: string;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <div>
        <p className="home-eyebrow">{eyebrow}</p>
        <h2 id={id} className="mt-2 text-2xl font-semibold tracking-[-0.025em] sm:text-[1.75rem]">
          {title}
        </h2>
      </div>
      <Link
        href={href}
        className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-content-secondary transition-colors hover:text-white"
      >
        {label}
        <ArrowUpRight size={16} aria-hidden="true" />
      </Link>
    </div>
  );
}

function HomeSkeletons({ kind, label }: { kind: "creator" | "listing"; label: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="overflow-hidden rounded-lg border border-white/10">
          <Skeleton
            className={
              kind === "creator" ? "aspect-[16/9] rounded-none" : "aspect-[4/3] rounded-none"
            }
          />
          <div className="space-y-3 p-4">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-10" />
          </div>
        </div>
      ))}
    </div>
  );
}

function HomeEmpty({
  icon,
  title,
  description,
  href,
  label
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  href: string;
  label: string;
}) {
  return (
    <div className="mt-6">
      <EmptyState
        icon={icon}
        title={title}
        description={description}
        action={
          <Link
            href={href}
            className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-semibold text-jam-mint"
          >
            {label}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        }
      />
    </div>
  );
}

function HomeError({ tr, onRetry }: { tr: boolean; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="mt-6 flex flex-col items-start gap-4 rounded-lg border border-jam-danger/30 bg-jam-danger/[0.04] p-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div>
        <p className="font-semibold">
          {tr ? "Bu alan şu anda yüklenemedi." : "This section could not be loaded."}
        </p>
        <p className="mt-1 text-sm text-content-secondary">
          {tr
            ? "Bağlantını kontrol edip yeniden deneyebilirsin."
            : "Check your connection and try again."}
        </p>
      </div>
      <Button variant="secondary" onClick={onRetry}>
        <RefreshCw size={16} aria-hidden="true" />
        {tr ? "Yeniden dene" : "Try again"}
      </Button>
    </div>
  );
}

function rankListings(listings: Listing[]) {
  return [...listings].sort((a, b) => getListingScore(b) - getListingScore(a));
}

function getListingScore(listing: Listing) {
  return (
    Number(listing.featured) * 1200 +
    listing.analytics.plays * 0.45 +
    listing.analytics.saves * 4 +
    listing.analytics.conversionRate * 36 +
    new Date(listing.createdAt).getTime() / 1e12
  );
}
