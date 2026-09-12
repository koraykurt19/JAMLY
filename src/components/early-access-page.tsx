"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Music4,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Users,
  Wallet
} from "lucide-react";
import { useI18n } from "@/components/language-provider";
import { EarlyAccessForm } from "@/components/early-access-form";
import { JamlyWordmark } from "@/components/jamly-logo";
import { Card, Pill } from "@/components/ui/surface";
import { getEarlyAccessCopy } from "@/lib/early-access-copy";
import { cn } from "@/lib/format";

const featureIcons = {
  music: Music4,
  sliders: SlidersHorizontal,
  sparkles: Sparkles,
  users: Users,
  shield: Shield,
  wallet: Wallet
} as const;

const heroImage =
  "https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=1800&q=84";

type WaitlistStats = {
  configured: boolean;
  total: number;
  verified: number;
  creators: number;
};

export function EarlyAccessPage() {
  const { language } = useI18n();
  const copy = getEarlyAccessCopy(language);
  const [stats, setStats] = useState<WaitlistStats | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/waitlist")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: WaitlistStats | null) => {
        if (active && data) setStats(data);
      })
      .catch(() => {
        // The counter is decoration; a failure must not break the page.
      });
    return () => {
      active = false;
    };
  }, []);

  const locale = language === "tr" ? "tr-TR" : "en-US";

  return (
    <div className="relative overflow-hidden">
      {/* Hero */}
      <section id="join" className="relative isolate overflow-hidden border-b border-white/8">
        <Image
          src={heroImage}
          alt={
            language === "tr"
              ? "Müzik prodüksiyon stüdyosunda çalışan üretici"
              : "Creator working in a music production studio"
          }
          fill
          priority
          sizes="100vw"
          className="object-cover object-center"
        />
        <div className="absolute inset-0 bg-[#080a0f]/74" />
        <div className="absolute inset-0 bg-[linear-gradient(90deg,#080a0f_4%,rgba(8,10,15,0.84)_47%,rgba(8,10,15,0.58)),linear-gradient(180deg,rgba(8,10,15,0.12)_0%,#080a0f_100%)]" />

        <div className="relative mx-auto grid min-h-[calc(100svh-72px)] w-full max-w-[1160px] items-center gap-10 px-4 py-10 sm:px-6 sm:py-12 lg:grid-cols-[minmax(0,1fr)_minmax(24rem,28rem)] lg:gap-12 lg:px-8">
          <div className="min-w-0 max-w-3xl">
            <JamlyWordmark className="mb-8" />
            <Pill tone="brand">{copy.badge}</Pill>
            <h1 className="mt-5 max-w-3xl text-balance text-[2.2rem] font-bold leading-[1.08] text-white sm:text-[3.15rem] lg:text-[3.7rem]">
              {copy.heroTitle}
            </h1>
            <p className="mt-5 max-w-2xl text-pretty text-base leading-7 text-white/72 sm:text-[17px]">
              {copy.heroSubtitle}
            </p>

            <WaitlistCounter stats={stats} copy={copy} locale={locale} />

            <div className="mt-8 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <a
                href="#early-access-form"
                className="focus-ring inline-flex min-h-control-lg items-center justify-center gap-2 rounded-md bg-jam-blue px-6 text-[15px] font-bold text-white transition hover:bg-jam-blue/88"
              >
                {copy.heroCta}
                <ArrowRight size={16} />
              </a>
            </div>
          </div>

          <div id="early-access-form" className="scroll-mt-24 lg:self-start">
            <EarlyAccessForm />
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-16 border-b border-white/8 py-14 sm:py-20">
        <div className="mx-auto grid w-full max-w-[1160px] gap-8 px-4 sm:px-6 lg:grid-cols-[0.68fr_1.32fr] lg:gap-10 lg:px-8">
          <header className="max-w-xl">
            <h2 className="text-[1.7rem] font-bold leading-tight text-white sm:text-[2.05rem]">
              {copy.valueTitle}
            </h2>
            <p className="mt-3 text-[15px] leading-7 text-white/62">{copy.valueSubtitle}</p>
          </header>

          <ul className="grid gap-3 sm:grid-cols-2">
            {copy.features.map((feature) => {
              const Icon = featureIcons[feature.icon as keyof typeof featureIcons] ?? Sparkles;
              return (
                <li key={feature.title}>
                  <Card className="flex h-full gap-4 p-4">
                    <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-md bg-jam-blue/12 text-jam-mint">
                      <Icon size={19} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-semibold text-white">{feature.title}</h3>
                      <p className="mt-1.5 text-[13.5px] leading-6 text-white/62">
                        {feature.body}
                      </p>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* Audiences */}
      <section className="border-b border-white/8 py-14 sm:py-20">
        <div className="mx-auto grid w-full max-w-[1160px] gap-8 px-4 sm:px-6 lg:grid-cols-[0.68fr_1.32fr] lg:gap-10 lg:px-8">
          <div>
            <h2 className="text-[1.7rem] font-bold leading-tight text-white sm:text-[2.05rem]">
              {copy.audienceTitle}
            </h2>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {copy.audiences.map((audience) => (
              <Card key={audience.key} className="flex flex-col gap-4">
                <div>
                  <h3 className="text-lg font-semibold text-white">{audience.title}</h3>
                  <p className="mt-1.5 text-[14px] leading-6 text-white/64">{audience.body}</p>
                </div>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {audience.points.map((point) => (
                    <li
                      key={point}
                      className="flex items-center gap-2 text-[13px] font-medium text-white/72"
                    >
                      <CheckCircle2
                        aria-hidden
                        size={15}
                        className="shrink-0 text-jam-mint"
                      />
                      {point}
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="border-b border-white/8 py-14 sm:py-20">
        <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="text-[1.7rem] font-bold leading-tight text-white sm:text-[2.05rem]">
              {copy.howTitle}
            </h2>
          </div>
          <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {copy.howSteps.map((step, index) => (
              <li key={step.title}>
                <Card className="h-full p-4">
                  <span
                    aria-hidden
                    className="flex size-8 items-center justify-center rounded-full border border-jam-blue/32 bg-jam-blue/10 text-[13px] font-bold text-jam-mint"
                  >
                    {index + 1}
                  </span>
                  <h3 className="mt-4 text-[15px] font-semibold text-white">{step.title}</h3>
                  <p className="mt-1.5 text-[13.5px] leading-6 text-white/62">{step.body}</p>
                </Card>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* FAQ */}
      <section className="border-b border-white/8 py-14 sm:py-20">
        <div className="mx-auto grid w-full max-w-[1160px] gap-8 px-4 sm:px-6 lg:grid-cols-[0.68fr_1.32fr] lg:gap-10 lg:px-8">
          <div>
            <h2 className="text-[1.7rem] font-bold leading-tight text-white sm:text-[2.05rem]">
              {copy.faqTitle}
            </h2>
          </div>
          <div className="flex flex-col gap-3">
            {copy.faq.map((item) => (
              <details
                key={item.q}
                className="group rounded-lg border border-white/8 bg-jam-surface/72 px-5 py-4 [&[open]]:bg-jam-surface"
              >
                <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-semibold text-white marker:hidden">
                  {item.q}
                  <ChevronDown
                    aria-hidden
                    size={17}
                    className="shrink-0 text-white/40 transition group-open:rotate-180"
                  />
                </summary>
                <p className="mt-3 text-[13.5px] leading-6 text-white/64">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Close */}
      <section className="py-14 sm:py-20">
        <div className="mx-auto w-full max-w-[820px] px-4 text-center sm:px-6 lg:px-8">
          <h2 className="text-[1.7rem] font-bold leading-tight text-white sm:text-[2.05rem]">
            {copy.finalTitle}
          </h2>
          <p className="mx-auto mt-3 max-w-lg text-[15px] leading-7 text-white/62">
            {copy.finalBody}
          </p>
          <a
            href="#early-access-form"
            className="focus-ring mt-7 inline-flex min-h-control-lg items-center justify-center gap-2 rounded-md bg-jam-blue px-7 text-[15px] font-bold text-white transition hover:bg-jam-blue/88"
          >
            {copy.heroCta}
            <ArrowRight size={16} />
          </a>
          <p className="mt-8 text-[13px] text-white/40">
            <Link
              href="https://getjamly.com/auth/sign-in"
              prefetch={false}
              className="focus-ring rounded underline-offset-4 hover:underline"
            >
              {language === "tr" ? "Admin / beta girişi" : "Admin / beta sign-in"}
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}

function WaitlistCounter({
  stats,
  copy,
  locale
}: {
  stats: WaitlistStats | null;
  copy: ReturnType<typeof getEarlyAccessCopy>;
  locale: string;
}) {
  // Never invent social proof: until the real number arrives we show nothing,
  // and a configured-but-empty list says so honestly.
  if (!stats?.configured) return null;

  if (stats.total === 0) {
    return (
      <p className="mt-7 text-[13px] font-semibold uppercase text-jam-mint">
        {copy.counterEmpty}
      </p>
    );
  }

  return (
    <div
      className={cn(
        "mt-7 inline-flex flex-wrap items-center justify-center gap-x-5 gap-y-2",
        "rounded-pill border border-white/10 bg-black/28 px-5 py-2.5"
      )}
    >
      <span className="flex items-baseline gap-2">
        <span className="text-xl font-bold tabular-nums text-white">
          {stats.total.toLocaleString(locale)}
        </span>
        <span className="text-[13px] font-medium text-white/60">{copy.counterLabel}</span>
      </span>
      {stats.verified > 0 ? (
        <span className="text-[13px] font-medium text-white/48">
          {stats.verified.toLocaleString(locale)} {copy.counterVerified}
        </span>
      ) : null}
      {stats.creators > 0 ? (
        <span className="text-[13px] font-medium text-white/48">
          {stats.creators.toLocaleString(locale)} {copy.counterCreators}
        </span>
      ) : null}
    </div>
  );
}
