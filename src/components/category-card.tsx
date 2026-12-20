import Link from "next/link";
import { ArrowUpRight, type LucideIcon } from "lucide-react";

export function CategoryCard({
  href,
  title,
  description,
  icon: Icon,
  accent = "blue"
}: {
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
  accent?: "blue" | "cyan";
}) {
  return (
    <Link
      href={href}
      className="focus-ring group flex min-h-40 flex-col justify-between rounded-lg border border-white/10 bg-jam-surface p-4 transition-colors duration-150 hover:border-jam-blue/50 hover:bg-jam-raised"
    >
      <div className="flex w-full items-center justify-between gap-3">
        <span
          className={`flex h-11 w-11 items-center justify-center rounded-md border ${
            accent === "cyan"
              ? "border-jam-mint/24 bg-jam-mint/10 text-jam-mint"
              : "border-jam-blue/24 bg-jam-blue/10 text-jam-blue"
          }`}
        >
          <Icon size={20} aria-hidden />
        </span>
        <ArrowUpRight
          size={18}
          aria-hidden
          className="shrink-0 text-content-secondary transition-colors group-hover:text-jam-mint"
        />
      </div>
      <div className="mt-4 min-w-0">
        <h3 className="text-base font-semibold text-white">{title}</h3>
        <p className="mt-1.5 line-clamp-2 text-[13px] leading-5 text-content-secondary">
          {description}
        </p>
      </div>
    </Link>
  );
}
