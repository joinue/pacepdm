import Link from "next/link";
import { SignedInSwap } from "./account-links";
import { Brand } from "./brand";
import { LOGIN_URL, REGISTER_URL } from "./links";

const LINKS = [
  { href: "/#product", label: "Product" },
  { href: "/#compare", label: "Compare" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/#questions", label: "FAQ" },
  { href: "/help", label: "Help" },
] as const;

export function SiteNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-foreground/8 bg-frame/70 backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-6 px-6">
        <Brand />
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="rounded-full px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <SignedInSwap
            className="inline-flex h-8 items-center rounded-full bg-foreground px-4 text-sm font-medium text-frame transition-opacity hover:opacity-90"
            signedOut={
              <>
                <a
                  href={LOGIN_URL}
                  className="rounded-full px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                >
                  Sign in
                </a>
                <a
                  href={REGISTER_URL}
                  className="inline-flex h-8 items-center rounded-full bg-foreground px-4 text-sm font-medium text-frame transition-opacity hover:opacity-90"
                >
                  Get started
                </a>
              </>
            }
          />
        </div>
      </div>
    </header>
  );
}
