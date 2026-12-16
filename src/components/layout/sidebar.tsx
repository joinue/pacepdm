"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { useNotifications } from "@/components/providers/notification-provider";
import { hasPermission } from "@/lib/permissions";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Logo } from "./logo";
import { navGroups, type BadgeKind } from "./nav-items";

function isItemActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

export function Sidebar({
  onNavigate,
  collapsed = false,
}: {
  onNavigate: () => void;
  collapsed?: boolean;
}) {
  const pathname = usePathname();
  const user = useTenantUser();
  const { pendingApprovalCount, counts } = useNotifications();

  // Map a nav item's badge kind to its live count. Approvals is a
  // task count (pending approval_decisions assigned to me), everything
  // else is an unread-notification count scoped by link prefix.
  function badgeCountFor(kind: BadgeKind | undefined): number {
    if (!kind) return 0;
    if (kind === "approvals") return pendingApprovalCount;
    return counts.byCategory[kind] ?? 0;
  }
  function badgeLabelFor(kind: BadgeKind, n: number): string {
    if (kind === "approvals") return `${n} pending approval${n === 1 ? "" : "s"}`;
    return `${n} unread notification${n === 1 ? "" : "s"}`;
  }
  // A group appears only if something in it survived the per-item permission
  // filter, so the Admin heading no longer renders above an empty list.
  const visibleGroups = navGroups
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (item) => !item.permission || hasPermission(user.permissions, item.permission)
      ),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <TooltipProvider delay={300}>
      <div
        className={cn(
          "flex flex-col h-full",
          collapsed ? "w-12" : "w-52 in-data-[slot=sheet-content]:w-full"
        )}
      >
        {/* Logo */}
        <Link
          href="/"
          onClick={onNavigate}
          aria-label="PACE PDM home"
          className={cn("flex items-center h-12", collapsed ? "justify-center" : "gap-2.5 px-5")}
        >
          <Logo size={20} />
          {!collapsed && (
            <span className="font-semibold text-sm tracking-tight leading-none">PACE PDM</span>
          )}
        </Link>

        {/* Navigation */}
        <nav
          aria-label="Main"
          className={cn(
            "flex-1 py-1 overflow-y-auto overflow-x-hidden",
            collapsed ? "px-1.5" : "px-3"
          )}
        >
          {visibleGroups.map((group, groupIdx) => {
            const headingId = group.label
              ? `nav-section-${group.label.toLowerCase().replace(/\s+/g, "-")}`
              : undefined;
            return (
              <div
                key={group.label ?? `group-${groupIdx}`}
                role="group"
                aria-labelledby={headingId}
                className={cn(
                  "space-y-0.5",
                  // Sections are told apart by space, not a rule.
                  groupIdx > 0 && (collapsed ? "mt-3" : "mt-4")
                )}
              >
                {group.label && !collapsed && (
                  <p
                    id={headingId}
                    className="px-2.5 pb-1 text-xs font-semibold tracking-tight text-muted-foreground"
                  >
                    {group.label}
                  </p>
                )}
                {group.items.map((item) => {
                  const active = isItemActive(pathname, item.href);
                  const badgeCount = badgeCountFor(item.badge);
                  const showBadge = !!item.badge && badgeCount > 0;
                  const badgeLabel = item.badge ? badgeLabelFor(item.badge, badgeCount) : "";

                  const link = (
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      aria-label={collapsed ? item.name : undefined}
                      className={cn(
                        "relative flex items-center rounded-md text-sm transition-[background-color,color,scale] duration-160 ease-out active:scale-98",
                        collapsed ? "h-9 w-9 justify-center" : "gap-2.5 px-2.5 py-1.5",
                        active
                          ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-xs dark:shadow-none"
                          : "text-foreground/75 hover:bg-foreground/5 hover:text-foreground dark:hover:bg-foreground/6"
                      )}
                    >
                      <item.icon className="w-3.75 h-3.75 shrink-0" aria-hidden="true" />
                      {!collapsed && <span className="truncate">{item.name}</span>}
                      {showBadge && !collapsed && (
                        <span
                          aria-label={badgeLabel}
                          className="ml-auto bg-primary text-primary-foreground text-4xs font-bold rounded-full min-w-4.5 h-4.5 flex items-center justify-center px-1"
                        >
                          {badgeCount > 9 ? "9+" : badgeCount}
                        </span>
                      )}
                      {showBadge && collapsed && (
                        <span
                          aria-label={badgeLabel}
                          className="absolute top-1 right-1 w-2 h-2 rounded-full bg-primary ring-2 ring-frame"
                        />
                      )}
                    </Link>
                  );

                  return collapsed ? (
                    <Tooltip key={item.href}>
                      <TooltipTrigger render={link} />
                      <TooltipContent side="right" sideOffset={8}>
                        {item.name}
                        {showBadge ? ` (${badgeCount})` : ""}
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    <div key={item.href}>{link}</div>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {!collapsed && (
          <div className="px-5 py-3">
            <p className="text-3xs text-muted-foreground/40 tracking-wide">v0.1.0</p>
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
