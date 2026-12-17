"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/platform", label: "Users" },
  { href: "/platform/bugs", label: "Bug reports" },
  { href: "/platform/features", label: "Feature requests" },
  // Lives in the app (an app path, so admin.<domain> sends it there).
  { href: "/operator/help", label: "Help feedback" },
];

/** The portal's pages, and the help feedback page beside them. On admin.<domain> `/` shows the first. */
export function PlatformNav() {
  const pathname = usePathname();
  const current = pathname === "/" ? "/platform" : pathname;
  return (
    <nav className="ml-2 flex items-center gap-1 overflow-x-auto" aria-label="Platform admin">
      {LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={current === link.href ? "page" : undefined}
          className={cn(
            "whitespace-nowrap rounded-md px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:bg-fill hover:text-foreground",
            current === link.href && "bg-fill text-foreground"
          )}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
