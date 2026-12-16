import "./motion.css";
import { SiteFooter } from "./site-footer";
import { SiteNav } from "./site-nav";

/**
 * The public site's frame: nav, content, footer.
 *
 * The marketing site is dark by design, whatever the visitor's system theme,
 * so the `dark` class is set here. It only switches the tokens for this
 * subtree; the app's own theme setting is untouched.
 */
export function MarketingShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="dark flex min-h-screen flex-col overflow-x-clip bg-frame text-foreground antialiased selection:bg-primary/30">
      <SiteNav />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
