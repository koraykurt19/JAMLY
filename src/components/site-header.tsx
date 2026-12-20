"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  FolderKanban,
  Heart,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Package,
  Settings,
  ShieldCheck,
  Store,
  Upload,
  UserRound
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { JamlyWordmark } from "@/components/jamly-logo";
import { ClientErrorBoundary } from "@/components/client-error-boundary";
import { LanguageToggle } from "@/components/language-toggle";
import { NotificationBell } from "@/components/notification-bell";
import { useI18n } from "@/components/language-provider";
import { useCurrentAccount } from "@/lib/use-current-account";

const MobileNavigationDrawer = dynamic(
  () =>
    import("@/components/mobile-navigation-drawer").then((module) => module.MobileNavigationDrawer),
  { ssr: false }
);

export function SiteHeader() {
  const { language, t } = useI18n();
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileDrawerMounted, setMobileDrawerMounted] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const focusLastItem = useRef(false);
  const accountMenuId = useId();
  const account = useCurrentAccount();
  const accountProfile = account.state.status === "signed-in" ? account.state.profile : null;
  const canWork = accountProfile?.accountStatus === "active";
  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  const closeAccountMenu = useCallback(() => setAccountMenuOpen(false), []);
  const navItems = [
    { href: "/marketplace", label: language === "tr" ? "Jam Alanı" : "Marketplace" },
    { href: "/discover", label: language === "tr" ? "Keşfet" : "Discover" },
    { href: "/jam-match", label: "JAM Match" }
  ];
  const workspaceItems = [
    { href: "/messages", label: t("navMessages"), icon: MessageCircle },
    {
      href: "/dashboard/buyer#orders",
      label: language === "tr" ? "Siparişler" : "Orders",
      icon: Package
    },
    {
      href: "/dashboard/buyer#favorites",
      label: language === "tr" ? "Favoriler" : "Favorites",
      icon: Heart
    }
  ];

  useEffect(() => {
    setMobileMenuOpen(false);
    setAccountMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const frame = window.requestAnimationFrame(() => {
      const items = accountMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
      if (items?.length) items[focusLastItem.current ? items.length - 1 : 0].focus();
    });
    function closeOutside(event: Event) {
      if (!accountMenuRef.current?.contains(event.target as Node)) setAccountMenuOpen(false);
    }
    function closeOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setAccountMenuOpen(false);
        accountButtonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [accountMenuOpen]);

  function moveAccountFocus(event: KeyboardEvent<HTMLElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(
      accountMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
    );
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  }

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-jam-ink/95 backdrop-blur-xl">
      <div className="mx-auto flex h-[72px] w-full max-w-[1440px] items-center gap-5 px-4 sm:px-6 lg:px-8 xl:px-10">
        <Link href="/" className="focus-ring shrink-0 rounded-md" aria-label="JAMLY">
          <JamlyWordmark />
        </Link>
        <nav
          className="hidden h-full items-center gap-1 xl:flex"
          aria-label={language === "tr" ? "Ana navigasyon" : "Main navigation"}
        >
          {navItems.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`focus-ring relative inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold transition-colors ${active ? "text-white" : "text-content-secondary hover:bg-white/5 hover:text-white"}`}
              >
                {item.label}
                {active ? (
                  <span className="absolute inset-x-3 -bottom-[14px] h-0.5 bg-jam-blue" />
                ) : null}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto hidden items-center gap-2 xl:flex">
          {canWork ? (
            <nav
              className="mr-1 flex items-center border-r border-white/10 pr-2"
              aria-label={language === "tr" ? "Çalışma alanı" : "Your workspace"}
            >
              {workspaceItems.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  aria-label={label}
                  title={label}
                  className="focus-ring flex h-11 w-11 items-center justify-center rounded-md text-content-secondary transition-colors hover:bg-white/5 hover:text-white"
                >
                  <Icon size={18} strokeWidth={1.8} />
                </Link>
              ))}
            </nav>
          ) : null}
          <LanguageToggle />
          {canWork ? (
            <Link
              href="/upload"
              className="focus-ring ml-1 inline-flex min-h-11 items-center gap-2 rounded-md bg-jam-mint px-4 text-sm font-bold text-jam-ink transition-colors hover:bg-white"
            >
              <Upload size={16} />
              {t("navUpload")}
            </Link>
          ) : null}
          {accountProfile ? (
            <>
              {canWork ? (
                <ClientErrorBoundary label="notification bell">
                  <NotificationBell userId={accountProfile.id} />
                </ClientErrorBoundary>
              ) : null}
              <div ref={accountMenuRef} className="relative">
                <button
                  ref={accountButtonRef}
                  type="button"
                  onClick={() => {
                    focusLastItem.current = false;
                    setAccountMenuOpen((open) => !open);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      focusLastItem.current = event.key === "ArrowUp";
                      setAccountMenuOpen(true);
                    }
                  }}
                  className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-md border border-white/10 px-3 text-sm font-semibold text-white transition-colors hover:bg-white/5"
                  aria-label={t("accountMenu")}
                  aria-haspopup="menu"
                  aria-expanded={accountMenuOpen}
                  aria-controls={accountMenuId}
                >
                  <UserRound size={17} className="text-jam-mint" />
                  <span className="max-w-20 truncate">@{accountProfile.handle}</span>
                  <ChevronDown
                    size={14}
                    className={`text-content-secondary transition-transform ${accountMenuOpen ? "rotate-180" : ""}`}
                  />
                </button>
                {accountMenuOpen ? (
                  <div
                    id={accountMenuId}
                    role="menu"
                    aria-label={t("accountMenu")}
                    onKeyDown={moveAccountFocus}
                    className="absolute right-0 top-[calc(100%+0.75rem)] z-50 w-64 rounded-lg border border-white/10 bg-jam-panel p-2 shadow-panel"
                  >
                    <div className="mb-1 border-b border-white/10 px-3 py-3">
                      <p className="truncate text-sm font-semibold text-white">
                        {accountProfile.fullName}
                      </p>
                      <p className="mt-1 truncate text-xs text-content-secondary">
                        @{accountProfile.handle}
                      </p>
                    </div>
                    {canWork ? (
                      <>
                        <AccountLink
                          href="/dashboard"
                          label={t("navDashboard")}
                          icon={LayoutDashboard}
                          onClick={closeAccountMenu}
                        />
                        <AccountLink
                          href="/dashboard/creator"
                          label={t("openSellerWorkspace")}
                          icon={Store}
                          onClick={closeAccountMenu}
                        />
                        <AccountLink
                          href="/collab"
                          label={language === "tr" ? "Collab projeleri" : "Collab projects"}
                          icon={FolderKanban}
                          onClick={closeAccountMenu}
                        />
                        <AccountLink
                          href={`/creators/${accountProfile.handle}`}
                          label={t("navProfile")}
                          icon={UserRound}
                          onClick={closeAccountMenu}
                        />
                      </>
                    ) : null}
                    <AccountLink
                      href="/account/profile"
                      label={t("profileSettings")}
                      icon={Settings}
                      onClick={closeAccountMenu}
                    />
                    <AccountLink
                      href="/account/settings"
                      label={t("accountSecurity")}
                      icon={ShieldCheck}
                      onClick={closeAccountMenu}
                    />
                    {accountProfile.isAdmin ? (
                      <AccountLink
                        href="/admin"
                        label={language === "tr" ? "Yönetim konsolu" : "Admin console"}
                        icon={ShieldCheck}
                        onClick={closeAccountMenu}
                      />
                    ) : null}
                    <div className="my-1 border-t border-white/10" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeAccountMenu();
                        void account.signOut();
                      }}
                      className="focus-ring flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm font-medium text-content-secondary transition-colors hover:bg-white/5 hover:text-white"
                    >
                      <LogOut size={17} />
                      {t("signOut")}
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          ) : account.state.status === "loading" ? (
            <span
              role="status"
              aria-label={language === "tr" ? "Hesap yükleniyor" : "Loading account"}
              className="ml-2 h-11 w-28 animate-pulse rounded-md bg-white/5 motion-reduce:animate-none"
            />
          ) : (
            <div className="ml-2 flex items-center gap-2">
              <Link
                href="/auth/sign-in"
                className="focus-ring inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold text-white hover:bg-white/5"
              >
                {t("navSignIn")}
              </Link>
              <Link
                href="/auth/sign-up"
                prefetch={false}
                className="focus-ring inline-flex min-h-11 items-center rounded-md bg-jam-mint px-4 text-sm font-bold text-jam-ink transition-colors hover:bg-white"
              >
                {language === "tr" ? "JAMLY'ye katıl" : "Join JAMLY"}
              </Link>
            </div>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2 xl:hidden">
          {canWork && accountProfile ? (
            <ClientErrorBoundary label="mobile notification bell">
              <NotificationBell userId={accountProfile.id} />
            </ClientErrorBoundary>
          ) : null}
          <button
            ref={mobileMenuButtonRef}
            type="button"
            onClick={() => {
              setMobileDrawerMounted(true);
              setMobileMenuOpen(true);
            }}
            className="focus-ring flex h-11 w-11 items-center justify-center rounded-md border border-white/10 text-white transition-colors hover:bg-white/5"
            aria-label={t("openMenu")}
            aria-expanded={mobileMenuOpen}
            aria-controls="jamly-mobile-navigation"
          >
            <Menu size={21} />
          </button>
        </div>
      </div>
      {mobileDrawerMounted ? (
        <MobileNavigationDrawer
          open={mobileMenuOpen}
          onClose={closeMobileMenu}
          navigationItems={navItems}
          triggerRef={mobileMenuButtonRef}
          account={accountProfile}
          onSignOut={account.signOut}
        />
      ) : null}
    </header>
  );
}

function AccountLink({
  href,
  label,
  icon: Icon,
  onClick
}: {
  href: string;
  label: string;
  icon: typeof UserRound;
  onClick: () => void;
}) {
  return (
    <Link
      href={href}
      role="menuitem"
      onClick={onClick}
      className="focus-ring flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium text-content-secondary transition-colors hover:bg-white/5 hover:text-white"
    >
      <Icon size={17} className="text-jam-mint" />
      {label}
    </Link>
  );
}
