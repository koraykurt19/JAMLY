"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/format";

export type UiSelectOption<T extends string> = {
  value: T;
  label: string;
  disabled?: boolean;
};

type UiSelectProps<T extends string> = {
  value: T;
  options: UiSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  placeholder?: string;
  variant?: "field" | "pill" | "ghost";
  className?: string;
  restoreFocusOnSelect?: boolean;
};

export function UiSelect<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder,
  variant = "field",
  className,
  restoreFocusOnSelect = true
}: UiSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const typeaheadRef = useRef({ value: "", at: 0 });
  const selectedOption = useMemo(
    () => options.find((option) => option.value === value),
    [options, value]
  );
  const label = selectedOption?.label || placeholder || ariaLabel;

  useEffect(() => {
    if (!open) return;

    function closeOnPointerDown(event: globalThis.PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function closeOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", closeOnPointerDown);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnPointerDown);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  useEffect(() => {
    if (open && activeIndex >= 0) {
      listRef.current
        ?.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`)
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, open]);

  function openList(fromEnd = false) {
    const selectedIndex = options.findIndex((option) => option.value === value && !option.disabled);
    const enabled = options
      .map((option, index) => (option.disabled ? -1 : index))
      .filter((index) => index >= 0);
    setActiveIndex(
      selectedIndex >= 0 ? selectedIndex : (enabled[fromEnd ? enabled.length - 1 : 0] ?? -1)
    );
    setOpen(true);
  }

  function move(direction: 1 | -1) {
    const enabled = options
      .map((option, index) => (option.disabled ? -1 : index))
      .filter((index) => index >= 0);
    if (!enabled.length) return;
    const position = enabled.indexOf(activeIndex);
    setActiveIndex(enabled[(position + direction + enabled.length) % enabled.length]);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) openList(event.key === "ArrowUp");
      else move(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const enabled = options
        .map((option, index) => (option.disabled ? -1 : index))
        .filter((index) => index >= 0);
      setActiveIndex(enabled[event.key === "Home" ? 0 : enabled.length - 1] ?? -1);
      setOpen(true);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open && activeIndex >= 0) selectOption(options[activeIndex]);
      else openList();
    } else if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    } else if (event.key === "Tab") {
      setOpen(false);
    } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const now = Date.now();
      const search =
        now - typeaheadRef.current.at < 700 ? typeaheadRef.current.value + event.key : event.key;
      typeaheadRef.current = { value: search, at: now };
      const matchingIndex = options.findIndex(
        (option) =>
          !option.disabled &&
          option.label.toLocaleLowerCase().startsWith(search.toLocaleLowerCase())
      );
      if (matchingIndex >= 0) {
        event.preventDefault();
        setActiveIndex(matchingIndex);
        setOpen(true);
      }
    }
  }

  function selectOption(option: UiSelectOption<T>) {
    if (option.disabled) return;
    onChange(option.value);
    setOpen(false);
    if (restoreFocusOnSelect) {
      buttonRef.current?.focus();
    }
  }

  return (
    <div
      ref={rootRef}
      className={cn("relative isolate", open && "z-50", className)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        className={cn(
          "focus-ring group flex min-h-11 w-full items-center justify-between gap-3 border text-left text-sm font-medium transition-colors duration-150",
          variant === "field" &&
            "min-h-12 rounded-md border-white/16 bg-jam-panel px-4 text-content hover:border-jam-blue/60",
          variant === "pill" &&
            "rounded-pill border-white/16 bg-jam-panel px-4 text-content-secondary hover:border-jam-blue/60 hover:text-white",
          variant === "ghost" &&
            "rounded-md border-transparent bg-transparent px-2 text-content-secondary hover:bg-white/6 hover:text-white"
        )}
      >
        <span className={cn("min-w-0 truncate", !selectedOption && "text-content-secondary")}>
          {label}
        </span>
        <ChevronDown
          size={16}
          aria-hidden
          className={cn(
            "shrink-0 text-content-secondary transition duration-150 group-hover:text-jam-mint",
            open && "rotate-180 text-jam-blue"
          )}
        />
      </button>

      {open ? (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className={cn(
            "absolute top-[calc(100%+0.5rem)] z-[999] max-h-72 w-full max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-md border border-white/16 bg-jam-raised p-1.5 shadow-panel",
            variant === "ghost" ? "right-0 min-w-[10rem]" : "left-0 min-w-0"
          )}
        >
          {options.map((option, index) => {
            const active = option.value === value;
            return (
              <button
                key={option.value}
                id={`${listId}-${index}`}
                data-option-index={index}
                type="button"
                role="option"
                aria-selected={active}
                disabled={option.disabled}
                aria-disabled={option.disabled || undefined}
                tabIndex={-1}
                onClick={() => selectOption(option)}
                onPointerMove={() => {
                  if (!option.disabled) setActiveIndex(index);
                }}
                className={cn(
                  "focus-ring flex min-h-11 w-full items-center justify-between gap-3 rounded px-3 py-2.5 text-left text-sm transition-colors",
                  active ? "text-jam-mint" : "text-content-secondary",
                  activeIndex === index ? "bg-white/10 text-white" : "hover:bg-white/6",
                  option.disabled && "cursor-not-allowed opacity-45"
                )}
              >
                <span className="min-w-0 truncate font-semibold">{option.label}</span>
                {active ? <Check size={15} className="shrink-0" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
