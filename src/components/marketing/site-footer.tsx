import Link from "next/link";
import { Brand } from "./brand";
import { CONTACT_URL, LOGIN_URL, REGISTER_URL } from "./links";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "/#product", label: "Features" },
      { href: "/#how", label: "How it works" },
      { href: "/#compare", label: "Compare" },
      { href: "/#pricing", label: "Pricing" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: REGISTER_URL, label: "Create a workspace" },
      { href: LOGIN_URL, label: "Sign in" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: CONTACT_URL, label: "Contact" },
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t border-foreground/8">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid gap-12 md:grid-cols-5">
          <div className="space-y-4 md:col-span-2">
            <Brand />
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              Product data management for hardware teams that have outgrown the spreadsheet.
            </p>
          </div>
          {COLUMNS.map((col) => (
            <div key={col.title} className="space-y-3">
              <p className="text-sm font-medium">{col.title}</p>
              <ul className="space-y-2.5">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link
                      href={l.href}
                      className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-14 flex flex-col gap-3 border-t border-foreground/8 pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>&copy; {new Date().getFullYear()} Joinue LLC. All rights reserved.</p>
          <p className="inline-flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
            Free while in beta
          </p>
        </div>
      </div>
    </footer>
  );
}
