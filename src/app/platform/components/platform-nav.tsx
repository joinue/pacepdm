"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/platform", label: "Users" },
  { href: "/platform/bugs", label: "Bug reports" },
  { href: "/platform/features", label: "Feature requests" },
  { href: "/platform/help", label: "Help feedback" },
  { href: "/platform/kitchen-sink", label: "Kitchen sink" },
];

/** The portal's pages. On admin.<domain> `/` shows the first. */
export function PlatformNav() {
  const pathname = usePathname();
  const current = pathname === "/" ? "/platform" : pathname;
  return (
    <nav
      className="flex items-center gap-1 overflow-x-auto px-4 py-2 sm:px-0 sm:py-0 [scrollbar-width:none]"
      aria-label="Platform admin"
    >
      {LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={current === link.href ? "page" : undefined}
          className={cn(
            "shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm sm:px-2.5 sm:py-1 text-muted-foreground transition-colors hover:bg-fill hover:text-foreground",
            current === link.href && "bg-fill text-foreground"
          )}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
