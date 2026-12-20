"use client";

import { cloneElement, useId, useState, type ReactElement } from "react";
import { cn } from "@/lib/format";

/** Wrap a focusable native control; its action/name must remain clear without the tooltip. */
export function Tooltip({
  label,
  children,
  className
}: {
  label: string;
  children: ReactElement<{ "aria-describedby"?: string }>;
  className?: string;
}) {
  const id = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = (hovered || focused) && !dismissed;

  return (
    <span
      className={cn("relative inline-flex", className)}
      onPointerEnter={() => {
        setHovered(true);
        setDismissed(false);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => {
        setFocused(true);
        setDismissed(false);
      }}
      onBlurCapture={() => setFocused(false)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setDismissed(true);
        }
      }}
    >
      {cloneElement(children, {
        "aria-describedby": open
          ? [children.props["aria-describedby"], id].filter(Boolean).join(" ")
          : children.props["aria-describedby"]
      })}
      {open ? (
        <span
          className="pointer-events-auto absolute bottom-full right-0 z-50 w-max max-w-[min(16rem,calc(100vw-2rem))] pb-2"
        >
          <span
            id={id}
            role="tooltip"
            className="block rounded-md border border-white/16 bg-jam-raised px-3 py-2 text-xs font-medium leading-5 text-content shadow-panel"
          >
            {label}
          </span>
        </span>
      ) : null}
    </span>
  );
}
