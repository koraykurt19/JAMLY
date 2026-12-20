"use client";

import Link from "next/link";
import { ArrowUpRight, AudioLines } from "lucide-react";
import { JamlyWordmark } from "@/components/jamly-logo";
import { LanguageToggle } from "@/components/language-toggle";
import { useI18n } from "@/components/language-provider";
import { createMailto, JAMLY_EMAILS } from "@/lib/jamly-contacts";

export function SiteFooter() {
  const { language } = useI18n();
  const groups = [
    {
      title: language === "tr" ? "Keşfet" : "Explore",
      links: [
        { href: "/marketplace", label: language === "tr" ? "Jam Alanı" : "Marketplace" },
        { href: "/discover", label: language === "tr" ? "Sesleri keşfet" : "Discover sounds" },
        { href: "/beats", label: language === "tr" ? "Beatler" : "Beats" },
        { href: "/services", label: language === "tr" ? "Müzik hizmetleri" : "Music services" },
        { href: "/jam-match", label: "JAM Match" }
      ]
    },
    {
      title: language === "tr" ? "Üreticiler için" : "For creators",
      links: [
        { href: "/upload", label: language === "tr" ? "İşini yayınla" : "Publish your work" },
        {
          href: "/dashboard/creator",
          label: language === "tr" ? "Üretici çalışma alanı" : "Creator workspace"
        },
        { href: "/collab", label: language === "tr" ? "Collab projeleri" : "Collab projects" },
        {
          href: "/#creators",
          label: language === "tr" ? "Üreticilerle tanış" : "Meet the creators"
        }
      ]
    },
    {
      title: language === "tr" ? "Bağlantıda kal" : "Get in touch",
      links: [
        {
          href: createMailto(JAMLY_EMAILS.support, {
            subject: language === "tr" ? "Jamly destek talebi" : "Jamly support request"
          }),
          label: language === "tr" ? "Destek ekibi" : "Support team"
        },
        {
          href: createMailto(JAMLY_EMAILS.payment, {
            subject: language === "tr" ? "Jamly ödeme desteği" : "Jamly payment support"
          }),
          label: language === "tr" ? "Ödeme desteği" : "Payment support"
        },
        {
          href: createMailto(JAMLY_EMAILS.contact, {
            subject: language === "tr" ? "Jamly iletişim" : "Contact Jamly"
          }),
          label: language === "tr" ? "Bize ulaş" : "Contact us"
        },
        {
          href: createMailto(JAMLY_EMAILS.social, {
            subject: language === "tr" ? "Jamly iş birliği" : "Jamly partnership"
          }),
          label: language === "tr" ? "İş birlikleri" : "Partnerships"
        }
      ]
    }
  ];

  return (
    <footer className="border-t border-white/10 bg-jam-panel/50">
      <div className="mx-auto w-full max-w-[1440px] px-4 pb-7 pt-12 sm:px-6 lg:px-8 xl:px-10">
        <div className="grid gap-10 lg:grid-cols-[1.1fr_1.9fr] lg:gap-16">
          <div className="max-w-sm">
            <Link href="/" className="focus-ring inline-block rounded-md" aria-label="JAMLY">
              <JamlyWordmark />
            </Link>
            <p className="mt-5 text-xl font-medium tracking-tight text-white">
              Make music. Together.
            </p>
            <p className="mt-3 max-w-xs text-sm leading-6 text-content-secondary">
              {language === "tr"
                ? "Fikrini bir sonraki sese taşı. Beat, müzik hizmeti ve yaratıcı iş birliği için buluşma noktası."
                : "Take your idea to its next sound. A meeting place for beats, music services and creative collaboration."}
            </p>
            <Link
              href="/marketplace"
              className="focus-ring mt-5 inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-jam-mint transition-colors hover:text-white"
            >
              {language === "tr" ? "Bir sonraki sesini bul" : "Find your next sound"}
              <ArrowUpRight size={17} />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3">
            {groups.map((group) => (
              <nav key={group.title} aria-label={group.title}>
                <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-white">
                  {group.title}
                </h2>
                <ul className="mt-3 space-y-1">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="focus-ring inline-flex min-h-11 items-center rounded-sm py-1 text-sm text-content-secondary transition-colors hover:text-white"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
        <div className="mt-10 flex flex-col gap-5 border-t border-white/10 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-content-secondary">
            © {new Date().getFullYear()} JAMLY.{" "}
            {language === "tr" ? "Tüm hakları saklıdır." : "All rights reserved."}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-xs text-content-secondary">
              <AudioLines size={15} className="text-jam-mint" />
              {language === "tr" ? "Müzik için bir arada." : "Connected by music."}
            </span>
            <LanguageToggle menuPlacement="top" />
          </div>
        </div>
      </div>
    </footer>
  );
}
