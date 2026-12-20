"use client";

import Link from "next/link";
import {
  ArrowRight,
  FolderKanban,
  Heart,
  LayoutDashboard,
  LogIn,
  LogOut,
  MessageCircle,
  Package,
  Settings,
  ShieldCheck,
  Store,
  Upload,
  UserRound,
  X
} from "lucide-react";
import type { KeyboardEvent, RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { JamlyWordmark } from "@/components/jamly-logo";
import { LanguageToggle } from "@/components/language-toggle";
import { useI18n } from "@/components/language-provider";
import { cn } from "@/lib/format";
import { usePathname } from "next/navigation";
import type { AccountAccessProfile } from "@/lib/account-access";

type NavigationItem = {
  href: string;
  label: string;
};

const DRAWER_CLOSE_MS = 240;

export function MobileNavigationDrawer({
  open,
  onClose,
  navigationItems,
  triggerRef,
  account,
  onSignOut
}: {
  open: boolean;
  onClose: () => void;
  navigationItems: NavigationItem[];
  triggerRef: RefObject<HTMLButtonElement | null>;
  account: AccountAccessProfile | null;
  onSignOut: () => Promise<void>;
}) {
  const { language, t } = useI18n();
  const pathname = usePathname();
  const canWork = account?.accountStatus === "active";
  const panelRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [present, setPresent] = useState(open);
  const [visible, setVisible] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setPortalTarget(document.body);
  }, []);

  useEffect(() => {
    if (!open || !present || !portalTarget) return;
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open, portalTarget, present]);

  useEffect(() => {
    let mountFrame = 0;
    let revealFrame = 0;
    let timer = 0;
    if (open) {
      setPresent(true);
      mountFrame = window.requestAnimationFrame(() => {
        revealFrame = window.requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        window.cancelAnimationFrame(mountFrame);
        window.cancelAnimationFrame(revealFrame);
      };
    }

    setVisible(false);
    timer = window.setTimeout(() => setPresent(false), DRAWER_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const scrollY = window.scrollY;
    const previousBody = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
      overscrollBehavior: document.body.style.overscrollBehavior
    };
    const previousRootOverflow = document.documentElement.style.overflow;
    const triggerElement = triggerRef.current;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    document.body.style.overscrollBehavior = "none";
    closeButtonRef.current?.focus();

    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    function handleDesktopResize(event: MediaQueryListEvent) {
      if (event.matches) onClose();
    }

    const desktopQuery = window.matchMedia("(min-width: 1280px)");
    document.addEventListener("keydown", handleEscape);
    desktopQuery.addEventListener("change", handleDesktopResize);

    return () => {
      document.documentElement.style.overflow = previousRootOverflow;
      document.body.style.overflow = previousBody.overflow;
      document.body.style.position = previousBody.position;
      document.body.style.top = previousBody.top;
      document.body.style.width = previousBody.width;
      document.body.style.overscrollBehavior = previousBody.overscrollBehavior;
      window.scrollTo({ top: scrollY, left: 0, behavior: "instant" });
      document.removeEventListener("keydown", handleEscape);
      desktopQuery.removeEventListener("change", handleDesktopResize);
      triggerElement?.focus();
    };
  }, [onClose, open, triggerRef]);

  if (!present || !portalTarget) return null;

  function keepFocusInside(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Tab" || !panelRef.current) return;
    const focusableElements = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    );
    const first = focusableElements[0];
    const last = focusableElements[focusableElements.length - 1];
    if (!first || !last) return;

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] h-[100dvh] overflow-hidden overscroll-none xl:hidden"
      aria-hidden={!open}
      inert={!open}
    >
      <div
        data-testid="mobile-navigation-overlay"
        onClick={onClose}
        className={cn(
          "absolute inset-0 cursor-default bg-black/72 backdrop-blur-[2px] transition-opacity duration-200 ease-out motion-reduce:duration-0",
          visible ? "opacity-100" : "opacity-0"
        )}
        aria-hidden="true"
      />

      <aside
        ref={panelRef}
        id="jamly-mobile-navigation"
        role="dialog"
        aria-modal="true"
        aria-label={t("mobileNavigation")}
        onKeyDown={keepFocusInside}
        className={cn(
          "absolute right-0 top-0 flex h-[100dvh] max-h-[100dvh] w-[min(24rem,94vw)] transform-gpu flex-col border-l border-white/10 bg-jam-panel shadow-panel transition-transform duration-200 ease-out will-change-transform motion-reduce:duration-0",
          visible ? "translate-x-0" : "translate-x-full"
        )}
      >
        <div className="flex h-[72px] shrink-0 items-center justify-between border-b border-white/10 px-5">
          <Link href="/" onClick={onClose} className="focus-ring rounded-md">
            <JamlyWordmark />
          </Link>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="focus-ring flex h-11 w-11 items-center justify-center rounded-md border border-white/10 text-white/70 transition hover:border-white/20 hover:bg-white/8 hover:text-white"
            aria-label={t("closeMenu")}
          >
            <X size={21} />
          </button>
        </div>

        <nav
          className="min-h-0 flex-1 overflow-y-auto px-4 py-5"
          aria-label={t("mobileNavigation")}
        >
          <p className="px-3 pb-3 text-xs font-semibold uppercase tracking-[0.12em] text-content-secondary">
            {language === "tr" ? "Sesini bul" : "Find your sound"}
          </p>
          <div className="space-y-1">
            {navigationItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                aria-current={pathname === item.href ? "page" : undefined}
                className={cn(
                  "focus-ring flex min-h-12 items-center justify-between rounded-md px-3 text-base font-semibold transition-colors",
                  pathname === item.href
                    ? "bg-jam-blue/12 text-white"
                    : "text-content-secondary hover:bg-white/5 hover:text-white"
                )}
              >
                {item.label}
                <ArrowRight size={17} className="text-jam-mint" />
              </Link>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-2 px-3">
            <Link
              href="/beats"
              onClick={onClose}
              className="focus-ring inline-flex min-h-11 items-center rounded-md border border-white/10 px-3 text-sm text-content-secondary hover:text-white"
            >
              {language === "tr" ? "Beatler" : "Beats"}
            </Link>
            <Link
              href="/services"
              onClick={onClose}
              className="focus-ring inline-flex min-h-11 items-center rounded-md border border-white/10 px-3 text-sm text-content-secondary hover:text-white"
            >
              {language === "tr" ? "Hizmetler" : "Services"}
            </Link>
            <Link
              href="/#creators"
              onClick={onClose}
              className="focus-ring inline-flex min-h-11 items-center rounded-md border border-white/10 px-3 text-sm text-content-secondary hover:text-white"
            >
              {language === "tr" ? "Üreticiler" : "Creators"}
            </Link>
          </div>

          <div className="my-5 h-px bg-white/10" />

          <div className="space-y-2">
            {account ? (
              <>
                <div className="px-3 pb-3">
                  <p className="truncate text-sm font-semibold text-white">{account.fullName}</p>
                  <p className="mt-1 truncate text-xs text-content-secondary">@{account.handle}</p>
                </div>
                {canWork ? (
                  <>
                    <DrawerAction
                      href="/messages"
                      label={t("navMessages")}
                      icon={MessageCircle}
                      onClick={onClose}
                    />
                    <DrawerAction
                      href="/dashboard/buyer#orders"
                      label={language === "tr" ? "Siparişler" : "Orders"}
                      icon={Package}
                      onClick={onClose}
                    />
                    <DrawerAction
                      href="/dashboard/buyer#favorites"
                      label={language === "tr" ? "Favoriler" : "Favorites"}
                      icon={Heart}
                      onClick={onClose}
                    />
                    <DrawerAction
                      href="/upload"
                      label={t("navUpload")}
                      icon={Upload}
                      onClick={onClose}
                    />
                    <DrawerAction
                      href="/dashboard"
                      label={t("navDashboard")}
                      icon={LayoutDashboard}
                      onClick={onClose}
                    />
                    <DrawerAction
                      href="/dashboard/creator"
                      label={t("openSellerWorkspace")}
                      icon={Store}
                      onClick={onClose}
                    />
                    <DrawerAction
                      href="/collab"
                      label={language === "tr" ? "Collab projeleri" : "Collab projects"}
                      icon={FolderKanban}
                      onClick={onClose}
                    />
                    <DrawerAction
                      href={`/creators/${account.handle}`}
                      label={t("navProfile")}
                      icon={UserRound}
                      onClick={onClose}
                    />
                  </>
                ) : null}
                <DrawerAction
                  href="/account/profile"
                  label={t("profileSettings")}
                  icon={Settings}
                  onClick={onClose}
                />
                <DrawerAction
                  href="/account/settings"
                  label={t("accountSecurity")}
                  icon={ShieldCheck}
                  onClick={onClose}
                />
                {account.isAdmin ? (
                  <DrawerAction
                    href="/admin"
                    label={language === "tr" ? "Yönetim konsolu" : "Admin console"}
                    icon={ShieldCheck}
                    onClick={onClose}
                  />
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void onSignOut();
                  }}
                  className="focus-ring mt-3 flex min-h-12 w-full items-center gap-3 rounded-md border-t border-white/10 px-3 text-left text-sm font-semibold text-content-secondary transition-colors hover:bg-white/5 hover:text-white"
                >
                  <LogOut size={18} className="text-jam-blue" />
                  {t("signOut")}
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/auth/sign-up"
                  prefetch={false}
                  onClick={onClose}
                  className="focus-ring flex min-h-12 items-center justify-between rounded-md bg-jam-mint px-4 text-sm font-bold text-jam-ink hover:bg-white"
                >
                  {language === "tr" ? "JAMLY'ye katıl" : "Join JAMLY"}
                  <ArrowRight size={17} />
                </Link>
                <DrawerAction
                  href="/auth/sign-in"
                  label={t("navSignIn")}
                  icon={LogIn}
                  onClick={onClose}
                />
              </>
            )}
          </div>
        </nav>

        <div className="relative z-10 shrink-0 border-t border-white/10 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <LanguageToggle menuPlacement="top" layout="drawer" />
        </div>
      </aside>
    </div>,
    portalTarget
  );
}

function DrawerAction({
  href,
  label,
  icon: Icon,
  onClick
}: {
  href: string;
  label: string;
  icon: typeof MessageCircle;
  onClick: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className="focus-ring flex min-h-12 items-center gap-3 rounded-md px-3 text-sm font-medium text-content-secondary transition-colors hover:bg-white/5 hover:text-white"
    >
      <Icon size={18} className="text-jam-blue" />
      {label}
    </Link>
  );
}
