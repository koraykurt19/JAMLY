"use client";

import { Check, ChevronDown, Coins, Languages } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { languageNames, type Language } from "@/lib/i18n";
import type { DisplayCurrency } from "@/lib/format";
import { useI18n } from "@/components/language-provider";

const languages: Language[] = ["tr", "en"];
const currencies: DisplayCurrency[] = ["USD", "TRY"];
type OpenMenu = "language" | "currency" | null;
type MenuPlacement = "top" | "bottom";
type ToggleLayout = "inline" | "drawer";

export function LanguageToggle({
  menuPlacement = "bottom",
  layout = "inline"
}: {
  menuPlacement?: MenuPlacement;
  layout?: ToggleLayout;
}) {
  const { language, setLanguage, currencyCode, setCurrencyCode, t } = useI18n();
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const closeMenu = useCallback(() => setOpenMenu(null), []);

  useEffect(() => {
    function closeOutside(event: Event) {
      if (!containerRef.current?.contains(event.target as Node)) setOpenMenu(null);
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={
        layout === "drawer" ? "grid w-full grid-cols-2 gap-2" : "flex items-center gap-1.5"
      }
    >
      <PreferenceDropdown
        icon={<Languages size={15} />}
        label={t("language")}
        value={languageNames[language]}
        shortValue={language.toUpperCase()}
        placement={menuPlacement}
        layout={layout}
        open={openMenu === "language"}
        onToggle={() => setOpenMenu(openMenu === "language" ? null : "language")}
        onClose={closeMenu}
      >
        {languages.map((item) => (
          <MenuButton
            key={item}
            active={language === item}
            label={languageNames[item]}
            onClick={() => {
              setLanguage(item);
              closeMenu();
            }}
          />
        ))}
      </PreferenceDropdown>
      <PreferenceDropdown
        icon={<Coins size={15} />}
        label={t("currency")}
        value={currencyCode === "USD" ? t("currencyUsd") : t("currencyTry")}
        shortValue={currencyCode}
        placement={menuPlacement}
        layout={layout}
        open={openMenu === "currency"}
        onToggle={() => setOpenMenu(openMenu === "currency" ? null : "currency")}
        onClose={closeMenu}
      >
        {currencies.map((item) => (
          <MenuButton
            key={item}
            active={currencyCode === item}
            label={item === "USD" ? t("currencyUsd") : t("currencyTry")}
            value={item}
            onClick={() => {
              setCurrencyCode(item);
              closeMenu();
            }}
          />
        ))}
      </PreferenceDropdown>
    </div>
  );
}

function PreferenceDropdown({
  icon,
  label,
  value,
  shortValue,
  placement,
  layout,
  open,
  onToggle,
  onClose,
  children
}: {
  icon: ReactNode;
  label: string;
  value: string;
  shortValue: string;
  placement: MenuPlacement;
  layout: ToggleLayout;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);
  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      const items = menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]');
      if (items?.length) items[focusLast.current ? items.length - 1 : 0].focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  function restoreTrigger() {
    onClose();
    triggerRef.current?.focus();
  }
  function handleMenuKeys(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      restoreTrigger();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []
    );
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (!items.length) return;
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  }

  return (
    <div className={`relative ${layout === "drawer" ? "min-w-0" : ""}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          focusLast.current = false;
          onToggle();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            focusLast.current = event.key === "ArrowUp";
            if (!open) onToggle();
            else {
              const items =
                menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]');
              if (items?.length) items[focusLast.current ? items.length - 1 : 0].focus();
            }
          } else if (event.key === "Escape" && open) {
            event.stopPropagation();
            onClose();
          }
        }}
        className={`focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-md border border-white/10 px-2.5 text-xs font-semibold text-content-secondary transition-colors hover:bg-white/5 hover:text-white ${layout === "drawer" ? "w-full justify-between bg-white/3" : ""}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        title={value}
      >
        <span aria-hidden="true">{icon}</span>
        <span className="text-white">{shortValue}</span>
        <ChevronDown
          size={13}
          className={`transition-transform ${placement === "top" ? (!open ? "rotate-180" : "") : open ? "rotate-180" : ""}`}
        />
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          data-placement={placement}
          onKeyDown={handleMenuKeys}
          onClick={restoreTrigger}
          className={`absolute z-[80] max-h-64 overflow-y-auto overscroll-contain rounded-lg border border-white/10 bg-jam-panel p-1.5 shadow-panel ${placement === "top" ? "bottom-[calc(100%+0.5rem)]" : "top-[calc(100%+0.5rem)]"} ${layout === "drawer" ? "inset-x-0 min-w-0" : "right-0 w-44"}`}
        >
          <p className="px-2.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-content-secondary">
            {label}
          </p>
          {children}
        </div>
      ) : null}
    </div>
  );
}

function MenuButton({
  active,
  label,
  value,
  onClick
}: {
  active: boolean;
  label: string;
  value?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      onClick={onClick}
      className={`focus-ring flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors ${active ? "bg-jam-blue/12 text-white" : "text-content-secondary hover:bg-white/5 hover:text-white"}`}
    >
      <span className="min-w-0">
        {label}
        {value ? (
          <span className="mt-0.5 block text-xs text-content-secondary">{value}</span>
        ) : null}
      </span>
      {active ? <Check size={15} className="shrink-0 text-jam-mint" /> : null}
    </button>
  );
}
